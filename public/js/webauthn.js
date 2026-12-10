document.addEventListener('DOMContentLoaded', () => {
  const { startRegistration, startAuthentication, browserSupportsWebAuthn } = window.SimpleWebAuthnBrowser || {};

  const biometricLoginBtn = document.getElementById('biometricLoginBtn');
  const biometricRegisterBtn = document.getElementById('biometricRegisterBtn');
  const alertBox = document.getElementById('biometricAlert');

  function showAlert(message, type = 'danger') {
    if (!alertBox) return alert(message);
    alertBox.className = `alert alert-${type} d-flex align-items-center`;
    alertBox.innerHTML = `<i class="fas fa-${type === 'success' ? 'check' : 'exclamation'}-circle me-2"></i><div>${message}</div>`;
    alertBox.classList.remove('d-none');
  }

  // Hide biometric button on unsupported browsers/devices
  if (biometricLoginBtn && (!browserSupportsWebAuthn || !browserSupportsWebAuthn())) {
    biometricLoginBtn.classList.add('d-none');
  }

  // Handle Biometric Login on /auth/login
  if (biometricLoginBtn) {
    biometricLoginBtn.addEventListener('click', async () => {
      try {
        biometricLoginBtn.disabled = true;
        const identifierInput = document.querySelector('input[name="loginIdentifier"]');
        const loginIdentifier = identifierInput ? identifierInput.value.trim() : '';

        const optRes = await fetch('/auth/webauthn/login/options', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({ loginIdentifier })
        });
        const optPayload = await optRes.json();
        if (!optRes.ok) throw new Error(optPayload.message || 'Unable to start biometric login');

        const assertionResponse = await startAuthentication({ optionsJSON: optPayload.data });

        const verifyRes = await fetch('/auth/webauthn/login/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify(assertionResponse)
        });
        const verifyPayload = await verifyRes.json();
        if (!verifyRes.ok) throw new Error(verifyPayload.message || 'Biometric verification failed');

        window.location.href = verifyPayload.data.redirectUrl;
      } catch (err) {
        if (err.name !== 'NotAllowedError') {
          showAlert(err.message || 'Biometric sign-in failed.');
        }
      } finally {
        biometricLoginBtn.disabled = false;
      }
    });
  }

  // Handle Biometric Enrollment inside Dashboard / Profile Settings
  if (biometricRegisterBtn) {
    biometricRegisterBtn.addEventListener('click', async () => {
      try {
        biometricRegisterBtn.disabled = true;

        const optRes = await fetch('/auth/webauthn/register/options', {
          headers: { 'Accept': 'application/json' }
        });
        const optPayload = await optRes.json();
        if (!optRes.ok) throw new Error(optPayload.message || 'Unable to start biometric setup');

        const attestationResponse = await startRegistration({ optionsJSON: optPayload.data });

        const verifyRes = await fetch('/auth/webauthn/register/verify', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
          body: JSON.stringify({
            ...attestationResponse,
            deviceName: navigator.platform || 'Personal Device'
          })
        });
        const verifyPayload = await verifyRes.json();
        if (!verifyRes.ok) throw new Error(verifyPayload.message || 'Registration failed');

        showAlert('Biometric login enabled for this device!', 'success');
      } catch (err) {
        if (err.name !== 'NotAllowedError') {
          showAlert(err.message || 'Could not register biometric device.');
        }
      } finally {
        biometricRegisterBtn.disabled = false;
      }
    });
  }
});