function fromBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  return Uint8Array.from(atob(padded), (char) => char.charCodeAt(0));
}

function toBase64Url(value) {
  const bytes = new Uint8Array(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function encodeCredential(credential) {
  const response = credential.response;
  const result = {
    id: credential.id,
    rawId: toBase64Url(credential.rawId),
    type: credential.type,
    response: {
      clientDataJSON: toBase64Url(response.clientDataJSON),
    },
    clientExtensionResults: credential.getClientExtensionResults?.() || {},
  };
  if (response.attestationObject) {
    result.response.attestationObject = toBase64Url(response.attestationObject);
    result.response.transports = response.getTransports?.() || [];
  } else {
    result.response.authenticatorData = toBase64Url(response.authenticatorData);
    result.response.signature = toBase64Url(response.signature);
    if (response.userHandle) result.response.userHandle = toBase64Url(response.userHandle);
  }
  return result;
}

async function ensurePlatformAuthenticator() {
  if (!window.isSecureContext) {
    throw new Error('La verificación biométrica necesita HTTPS. En localhost solo funciona en el mismo dispositivo que ejecuta el servidor.');
  }
  if (!navigator.credentials || !window.PublicKeyCredential) {
    throw new Error('Este navegador no admite verificación biométrica. Usa Chrome, Edge o Safari actualizado.');
  }
  const check = window.PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable;
  if (typeof check === 'function' && !(await check.call(window.PublicKeyCredential))) {
    if (location.hostname === 'localhost' || location.hostname === '127.0.0.1') {
      throw new Error('Esta computadora no tiene Windows Hello u otro autenticador biométrico compatible configurado. Para usar el rostro o huella del celular, publica el sistema con HTTPS y ábrelo desde ese celular.');
    }
    throw new Error('Este dispositivo no tiene un autenticador biométrico compatible disponible. Configura Face ID, huella o Windows Hello y vuelve a intentarlo.');
  }
}

export async function registerDevice(options) {
  await ensurePlatformAuthenticator();
  const publicKey = {
    ...options,
    challenge: fromBase64Url(options.challenge),
    user: { ...options.user, id: fromBase64Url(options.user.id) },
    excludeCredentials: (options.excludeCredentials || []).map((item) => ({
      ...item,
      id: fromBase64Url(item.id),
    })),
  };
  let credential;
  try {
    credential = await navigator.credentials.create({ publicKey });
  } catch (error) {
    if (error?.name === 'NotAllowedError' && location.hostname === 'localhost') {
      throw new Error('El navegador no pudo usar un autenticador de este dispositivo con localhost. Configura Windows Hello o publica el sistema con HTTPS para registrarte desde el celular.');
    }
    throw error;
  }
  if (!credential) throw new Error('No se completó el registro biométrico.');
  return encodeCredential(credential);
}

export async function verifyDevice(options) {
  await ensurePlatformAuthenticator();
  const publicKey = {
    ...options,
    challenge: fromBase64Url(options.challenge),
    allowCredentials: (options.allowCredentials || []).map((item) => ({
      ...item,
      id: fromBase64Url(item.id),
    })),
  };
  let credential;
  try {
    credential = await navigator.credentials.get({ publicKey });
  } catch (error) {
    if (error?.name === 'NotAllowedError') {
      throw new Error('No se completó la verificación del dispositivo. Comprueba que Face ID, huella o Windows Hello estén disponibles y vuelve a intentarlo.');
    }
    throw error;
  }
  if (!credential) throw new Error('No se completó la verificación biométrica.');
  return encodeCredential(credential);
}
