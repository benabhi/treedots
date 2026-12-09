// Cifrado opcional de la base: pantalla para desbloquear y opciones en Configuración.
import { api } from './api.js';
import { h, modal, toast } from './ui.js';
import { icons } from './icons.js';
import { t as tr } from './i18n.js';

/** Si la base está cifrada y bloqueada, muestra la pantalla de contraseña y espera. */
export async function ensureUnlocked() {
  const st = await api.dbStatus().catch(() => ({ locked: false }));
  if (!st.locked) return;
  await new Promise((resolve) => {
    const input = h('input', { type: 'password', class: 'Unlock-input', placeholder: tr('Contraseña'), autocomplete: 'current-password' });
    const msg = h('div', { class: 'Unlock-msg' });
    const btn = h('button', { class: 'Btn is-primary Unlock-btn', text: tr('Abrir') });
    const el = h('div', { class: 'Unlock' },
      h('form', { class: 'Unlock-box' },
        h('div', { class: 'Unlock-logo', html: icons.logo || '' }),
        h('div', { class: 'Unlock-title', text: tr('Base de datos cifrada') }),
        h('div', { class: 'Unlock-sub', text: st.path || '' }),
        input, btn, msg));
    const go = async (e) => {
      e && e.preventDefault();
      if (!input.value) return;
      btn.disabled = true; msg.textContent = tr('Abriendo…');
      try {
        if (await api.unlockDb(input.value)) { el.remove(); resolve(); return; }
        msg.textContent = tr('La contraseña no es correcta.');
        input.select();
      } catch (err) { msg.textContent = tr('No se pudo abrir: ') + err; }
      btn.disabled = false;
    };
    el.querySelector('form').addEventListener('submit', go);
    document.body.append(el);
    setTimeout(() => input.focus(), 0);
  });
}

function passwordDialog({ title, intro, needCurrent, needNew, warn, okLabel }) {
  return new Promise((resolve) => {
    const cur = h('input', { type: 'password', class: 'Finder-input', placeholder: tr('Contraseña actual') });
    const pw1 = h('input', { type: 'password', class: 'Finder-input', placeholder: tr('Contraseña nueva') });
    const pw2 = h('input', { type: 'password', class: 'Finder-input', placeholder: tr('Repetila') });
    const agree = h('input', { type: 'checkbox' });
    const err = h('div', { class: 'Unlock-msg' });
    let done = false;
    const body = h('div', { class: 'Cipher-dialog' },
      intro ? h('p', { text: intro }) : null,
      warn ? h('div', { class: 'Cipher-warn' }, h('b', { text: tr('Importante: ') }), warn) : null,
      needCurrent ? cur : null, needNew ? pw1 : null, needNew ? pw2 : null,
      warn ? h('label', { class: 'Cipher-agree' }, agree, tr(' Entiendo que si olvido la contraseña pierdo mis datos')) : null,
      err);
    const m = modal({
      title, body, width: 460,
      buttons: [
        { label: tr('Cancelar'), action: () => { done = true; resolve(null); } },
        { label: okLabel, primary: true, action: () => {
          if (needNew && pw1.value.length < 4) { err.textContent = tr('Usá al menos 4 caracteres.'); return false; }
          if (needNew && pw1.value !== pw2.value) { err.textContent = tr('Las contraseñas no coinciden.'); return false; }
          if (warn && !agree.checked) { err.textContent = tr('Marcá la casilla para confirmar.'); return false; }
          if (needCurrent && !cur.value) { err.textContent = tr('Escribí la contraseña actual.'); return false; }
          done = true; resolve({ current: cur.value, password: pw1.value });
        } },
      ],
      onClose: () => { if (!done) resolve(null); },
    });
    setTimeout(() => (needCurrent ? cur : pw1).focus(), 0);
    return m;
  });
}

/** Filas de Configuración → Seguridad. */
export async function securityRows(app, row) {
  const st = await api.dbStatus().catch(() => ({ encrypted: false }));
  const after = async (msg) => { toast(msg, 3500); app.openSettingsAgain && app.openSettingsAgain(); };
  const run = async (fn, msg) => {
    try { if (app.store) await app.store.flush(); await fn(); await after(msg); }
    catch (e) { toast(tr(String(e)), 4000); }
  };
  if (!st.encrypted) {
    return [row(tr('Cifrar la base de datos'), h('button', { class: 'Btn', text: tr('Cifrar…'), onclick: async () => {
      const r = await passwordDialog({ title: tr('Cifrar la base de datos'), okLabel: tr('Cifrar'), needNew: true,
        intro: tr('Todo (documentos, archivos, notas e historial) queda cifrado. Al abrir treedots se pide la contraseña. Las copias de seguridad nuevas también quedan cifradas (la exportación JSON, Markdown u OPML no: es texto para llevar a otro lado).'),
        warn: tr('no hay forma de recuperar la contraseña. Si la olvidás, nadie puede abrir tus datos, ni siquiera vos. Anotala en un lugar seguro.') });
      if (r) run(() => api.setDbPassword('', r.password), tr('Listo: la base está cifrada'));
    } }), tr('Opcional. Protege tus datos si alguien copia el archivo o usa tu PC'))];
  }
  return [
    row(tr('Cifrado'), h('span', { class: 'Cipher-on', html: (icons.check || '') + '<span>' + tr('Activado') + '</span>' }), tr('La base solo se abre con tu contraseña')),
    row(tr('Bloquear ahora'), h('button', { class: 'Btn', text: tr('Bloquear'), onclick: async () => {
      if (app.store) await app.store.flush();
      await api.lockDb(); location.reload();
    } }), tr('Cierra los datos hasta que vuelvas a poner la contraseña')),
    row(tr('Cambiar contraseña'), h('button', { class: 'Btn', text: tr('Cambiar…'), onclick: async () => {
      const r = await passwordDialog({ title: tr('Cambiar contraseña'), okLabel: tr('Cambiar'), needCurrent: true, needNew: true,
        warn: tr('si olvidás la contraseña nueva, los datos no se pueden recuperar.') });
      if (r) run(() => api.setDbPassword(r.current, r.password), tr('Contraseña cambiada'));
    } })),
    row(tr('Quitar el cifrado'), h('button', { class: 'Btn', text: tr('Quitar…'), onclick: async () => {
      const r = await passwordDialog({ title: tr('Quitar el cifrado'), okLabel: tr('Quitar cifrado'), needCurrent: true,
        intro: tr('La base vuelve a guardarse sin cifrar. Las copias de seguridad que ya están cifradas siguen pidiendo la contraseña de antes.') });
      if (r) run(() => api.setDbPassword(r.current, ''), tr('La base ya no está cifrada'));
    } })),
  ];
}
