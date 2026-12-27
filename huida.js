'use strict';
// Portada, carga del juego, nombre y clasificación. Godot habla con window.huida.
(() => {
  const API = ['localhost', '127.0.0.1'].includes(location.hostname) && location.port === '8445' ? 'http://127.0.0.1:3190' : 'https://huida.pmalave.com';
  const JUEGO = 'https://pmalave.github.io/huida/';
  const $ = (id) => document.getElementById(id);
  const canvas = $('canvas'), portada = $('portada'), tabla = $('tabla'), jugar = $('jugar'), aviso = $('aviso');
  const leer = (k, d) => { try { return JSON.parse(localStorage.getItem('huida.' + k)) ?? d; } catch { return d; } };
  const poner = (k, v) => { try { localStorage.setItem('huida.' + k, JSON.stringify(v)); } catch { /* modo privado */ } };
  const cifra = (n) => String(n).replace(/\B(?=(\d{3})+$)/g, '.');
  let jugador = leer('jugador', '');
  if (!/^[0-9a-f]{32}$/.test(jugador)) {
    jugador = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    poner('jugador', jugador);
  }
  let pausar = null, desdePortada = true, actual = 1, ficha = '', vez = 0;

  async function pedir(ruta, datos) {
    const corte = new AbortController(), reloj = setTimeout(() => corte.abort(), 9000);
    try {
      const r = await fetch(API + ruta, { signal: corte.signal, ...(datos && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(datos) }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw Object.assign(new Error(d.error || 'La clasificación no responde. Prueba en un rato.'), { rechazo: r.status === 400 });
      return d;
    } catch (e) {
      throw e.rechazo !== undefined ? e : new Error('Sin conexión con la clasificación. Tu marca sigue guardada aquí.');
    } finally { clearTimeout(reloj); }
  }
  const contar = (n) => { if (n > 0) { $('jugadores').textContent = n === 1 ? '1 jugador ya ha huido' : `${cifra(n)} jugadores ya han huido`; $('jugadores').hidden = false; } };
  const pedirFicha = () => pedir('/partida').then((d) => { ficha = d.ficha; contar(d.jugadores); }).catch(() => {});
  pedirFicha();

  // Visitas: cada paso suma uno por navegador y día. No se envía quién es, solo de dónde viene y si es un móvil.
  // Abrir una vez con ?yo deja de contar ese navegador.
  const busca = new URLSearchParams(location.search);
  if (busca.has('yo')) poner('nocontar', true);
  const SITIOS = { x: /^(t\.co|(.+\.)?(x|twitter)\.com)$/, google: /(^|\.)google\./, github: /(^|\.)github\.com$/, instagram: /(^|\.)instagram\.com$/, facebook: /(^|\.)facebook\.com$/, whatsapp: /(^|\.)whatsapp\.com$/, linkedin: /(^|\.)(linkedin\.com|lnkd\.in)$/, reddit: /(^|\.)reddit\.com$/ };
  const origen = (() => {
    if (Object.hasOwn(SITIOS, busca.get('de') || '')) return busca.get('de');
    let h = ''; try { h = new URL(document.referrer).hostname; } catch { /* sin procedencia */ }
    if (!h || h === location.hostname) return 'directo';
    return Object.keys(SITIOS).find((k) => SITIOS[k].test(h)) || 'otro';
  })();
  const pasos = new Set();
  function paso(que) {
    if (pasos.has(que) || leer('nocontar', false)) return;
    pasos.add(que);
    const hoy = new Date().toDateString(), d = leer('dia', {}), hechos = d.hoy === hoy ? d.hechos : [];
    if (hechos.includes(que)) return;
    poner('dia', { hoy, hechos: [...hechos, que] });
    pedir('/visita', { que, de: origen, movil: matchMedia('(hover:none) and (pointer:coarse)').matches }).catch(() => {});
  }
  paso('visita');

  // Se guarda aquí la mejor marca y se envía cuando hay nombre.
  async function enviar(p) {
    const m = leer('marca' + p, null), nombre = leer('nombre', '');
    if (!m || m.enviada || !nombre) return null;
    const d = await pedir('/puntos', { ...m, ficha: m.ficha || ficha, jugador, nombre });
    const ahora = leer('marca' + p, null);
    if (ahora && ahora.puntos === m.puntos) poner('marca' + p, { ...ahora, enviada: true });
    return d;
  }

  function pintar(d) {
    const lista = $('lista');
    lista.replaceChildren(...d.filas.map((f, i) => {
      const li = document.createElement('li');
      if (f.yo) li.className = 'yo';
      for (const t of [i + 1, f.nombre + (f.meta ? ' 🏁' : ''), cifra(f.puntos)]) { const s = document.createElement('span'); s.textContent = t; li.append(s); }
      return li;
    }));
    aviso.textContent = d.puesto ? `Vas en el puesto ${d.puesto} de ${d.total}` : d.total ? '' : 'Nadie todavía. ¡Estrénala!';
  }

  async function mostrar(p) {
    actual = p; const esta = ++vez;
    document.querySelectorAll('.pestanas button').forEach((b) => b.classList.toggle('activa', +b.dataset.p === p));
    const m = leer('marca' + p, null), nombre = leer('nombre', '');
    $('ficha').hidden = !m || !!nombre;
    $('compartir').hidden = !m;
    if (m) $('logro').textContent = `Has hecho ${cifra(m.puntos)} puntos`;
    $('lista').replaceChildren(); aviso.textContent = 'Cargando…';
    let pega = '';
    try {
      let d = null;
      try { d = await enviar(p); } catch (e) { if (!e.rechazo) throw e; pega = e.message; }
      d = d || await pedir(`/top?pantalla=${p}&jugador=${jugador}`);
      if (esta === vez) { pintar(d); if (pega) aviso.textContent = pega; }
    } catch (e) { if (esta === vez) aviso.textContent = e.message; }
  }

  function abrir(p) { tabla.hidden = false; if (pausar) pausar(true); mostrar(p); }
  function volver() { tabla.hidden = true; seguir(); }
  // En el móvil se juega en horizontal; en vertical se para y se avisa, salvo que se pida lo contrario.
  const dedos = matchMedia('(hover:none) and (pointer:coarse)'), depie = matchMedia('(orientation:portrait)');
  let vertical = false;
  const torcido = () => dedos.matches && depie.matches && !vertical;
  function seguir() {
    if (desdePortada || !tabla.hidden) return;
    const mal = torcido(); $('girar').hidden = !mal;
    if (!mal) canvas.focus();
    if (pausar) pausar(mal);
  }
  depie.addEventListener('change', () => { if (torcido() || !$('girar').hidden) seguir(); });
  $('vertical').addEventListener('click', () => { vertical = true; seguir(); });
  // Android deja fijar la orientación a pantalla completa; el iPhone no.
  async function tumbar() {
    if (!dedos.matches || !screen.orientation?.lock || !document.documentElement.requestFullscreen) return;
    try { await document.documentElement.requestFullscreen({ navigationUI: 'hide' }); await screen.orientation.lock('landscape'); } catch { /* sigue el aviso */ }
  }

  $('ficha').addEventListener('submit', async (e) => {
    e.preventDefault();
    const nombre = $('nombre').value.trim(), p = actual;
    if (nombre.length < 2) { aviso.textContent = 'El nombre: de 2 a 14 letras o números'; return; }
    const antes = leer('nombre', ''); poner('nombre', nombre); aviso.textContent = 'Apuntando…';
    try { const d = await enviar(p); $('nombre').blur(); $('ficha').hidden = true; if (d) pintar(d); }
    catch (err) { poner('nombre', antes); aviso.textContent = err.message; }
  });
  document.querySelectorAll('.pestanas button').forEach((b) => b.addEventListener('click', () => mostrar(+b.dataset.p)));
  $('volver').addEventListener('click', volver);
  $('ver').addEventListener('click', () => abrir(1));
  $('compartir').addEventListener('click', () => {
    const m = leer('marca' + actual, null); if (!m) return;
    const quien = ['una bola gigante', 'un toro de piedra', 'un alienígena'][actual - 1];
    window.open('https://x.com/intent/post?text=' + encodeURIComponent(`He hecho ${cifra(m.puntos)} puntos huyendo de ${quien} en Huida. ¿Me superas?`) + '&url=' + encodeURIComponent(JUEGO + '?de=x'), '_blank', 'noopener');
  });
  jugar.addEventListener('click', () => { desdePortada = false; portada.hidden = true; tumbar(); seguir(); paso('juega'); pedir('/jugar', { jugador }).then((d) => contar(d.jugadores)).catch(() => {}); });

  window.huida = {
    conectar(f) {
      pausar = f; f(true); paso('carga');
      jugar.disabled = false; jugar.textContent = 'Jugar'; document.querySelector('.carga').classList.add('lista');
    },
    abrir,
    record(texto) {
      const m = JSON.parse(texto), antes = leer('marca' + m.pantalla, null);
      paso('pantalla' + m.pantalla); if (m.meta) paso('meta' + m.pantalla);
      if (antes && antes.puntos >= m.puntos) return;
      poner('marca' + m.pantalla, { ...m, ficha });
      if (!ficha) pedirFicha();
      enviar(m.pantalla).catch(() => {});
    },
  };

  // Un paquete por tipo de gráfica: así se baja la mitad.
  const falla = (t) => { jugar.textContent = 'No se puede abrir'; document.querySelector('.lema').textContent = t; };
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) { falla('Este navegador no tiene WebGL 2. Prueba con Safari o Chrome actualizados.'); return; }
  const paquete = gl.getExtension('WEBGL_compressed_texture_s3tc') ? 'index.pck' : 'movil.pck';
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  // La descarga ocupa el 80 % de la barra; montar el juego, el resto.
  const mover = (f) => { $('barra').style.transform = `scaleX(${f})`; $('corredor').style.transform = `translateX(${f * 100}%)`; };
  let montando = false;
  const bajando = (f) => {
    if (montando) return;
    if (f < 0.995) { mover(f * 0.8); jugar.textContent = 'Preparando la huida'; return; }
    montando = true; $('carga').classList.add('montando'); mover(0.97); jugar.textContent = 'Levantando el templo';
  };
  const peso = { ...GODOT_CONFIG.fileSizes, ...window.PESOS };
  new Engine({ ...GODOT_CONFIG, fileSizes: peso }).startGame({
    mainPack: paquete,
    onProgress: (a, b) => { if (b > 0) bajando(Math.min(1, a / b)); },
  }).catch((e) => { console.error(e); falla('Algo ha fallado al cargar. Recarga la página.'); });
})();
