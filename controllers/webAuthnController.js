const {
  generateRegistrationOptions,
  verifyRegistrationResponse,
  generateAuthenticationOptions,
  verifyAuthenticationResponse
} = require('@simplewebauthn/server');

const User = require('../models/User');
const WebAuthnCredential = require('../models/WebAuthnCredential');
const ResponseHandler = require('../utils/responseHandler');
const AuditService = require('../services/AuditService');
const env = require('../config/env');

function getRelyingParty(req) {
  if (process.env.NODE_ENV === 'production') {
    return {
      rpName: env.RP_NAME || 'WAPTS',
      rpID: env.RP_ID,
      rpOrigin: env.RP_ORIGIN
    };
  }

  return {
    rpName: env.RP_NAME || 'WAPTS',
    rpID: env.RP_ID || req.hostname,
    rpOrigin: env.RP_ORIGIN || `${req.protocol}://${req.get('host')}`
  };
}

const { rpName: RP_NAME, rpID: RP_ID, rpOrigin: RP_ORIGIN } = getRelyingParty();

// 1. REGISTRATION: Generate challenge options (User must be logged in)
exports.getRegisterOptions = async (req, res, next) => {
  try {
    const existingCreds = await WebAuthnCredential.find({ userId: req.user._id }).lean();

    const options = await generateRegistrationOptions({
      rpName: RP_NAME,
      rpID: RP_ID,
      userName: req.user.loginIdentifier,
      // SimpleWebAuthn v10+ requires userID as a Uint8Array without PII
      userID: new TextEncoder().encode(req.user._id.toString()),
      userDisplayName: req.user.fullName || req.user.loginIdentifier,
      attestationType: 'none',
      excludeCredentials: existingCreds.map((cred) => ({
        id: cred.credentialID,
        transports: cred.transports
      })),
      authenticatorSelection: {
        residentKey: 'preferred',
        userVerification: 'required' // Forces biometric/PIN check on device
      }
    });

    req.session.webAuthnChallenge = options.challenge;
    return ResponseHandler.success(res, options, 'Registration options generated');
  } catch (err) {
    next(err);
  }
};

// 2. REGISTRATION: Verify signed attestation and save credential
exports.verifyRegister = async (req, res, next) => {
  try {
    const expectedChallenge = req.session.webAuthnChallenge;
    delete req.session.webAuthnChallenge;

    if (!expectedChallenge) {
      return ResponseHandler.error(res, 'Biometric registration session expired. Please try again.', 400);
    }

    const verification = await verifyRegistrationResponse({
      response: req.body,
      expectedChallenge,
      expectedOrigin: RP_ORIGIN,
      expectedRPID: RP_ID,
      requireUserVerification: true
    });

    if (!verification.verified || !verification.registrationInfo) {
      return ResponseHandler.error(res, 'Biometric verification failed.', 400);
    }

    const { credential, credentialDeviceType, credentialBackedUp } = verification.registrationInfo;

    await WebAuthnCredential.create({
      userId: req.user._id,
      credentialID: credential.id,
      publicKey: Buffer.from(credential.publicKey),
      counter: credential.counter,
      deviceType: credentialDeviceType,
      backedUp: credentialBackedUp,
      transports: credential.transports || [],
      deviceName: req.body.deviceName || 'Registered Device'
    });

    await AuditService.log(
      'BIOMETRIC_ENROLL',
      'User',
      req.user._id,
      req.user,
      null,
      { credentialID: credential.id },
      req.ip,
      req.headers['user-agent']
    );

    return ResponseHandler.success(res, { verified: true }, 'Biometric login enabled successfully');
  } catch (err) {
    return ResponseHandler.error(res, err.message || 'Failed to register biometric device', 400);
  }
};

// 3. AUTHENTICATION: Generate login challenge (supports identifier-first OR passkey autofill)
exports.getLoginOptions = async (req, res, next) => {
  try {
    const { loginIdentifier } = req.body || {};
    let allowCredentials = [];

    if (loginIdentifier && loginIdentifier.trim()) {
      const user = await User.findOne({ loginIdentifier: loginIdentifier.trim(), isDeleted: false }).lean();
      if (!user) {
        return ResponseHandler.error(res, 'No account found with that identifier.', 404);
      }

      const creds = await WebAuthnCredential.find({ userId: user._id }).lean();
      if (!creds.length) {
        return ResponseHandler.error(res, 'Biometric login is not set up for this account. Sign in with your password first.', 400);
      }

      allowCredentials = creds.map((c) => ({
        id: c.credentialID,
        transports: c.transports
      }));
      req.session.webAuthnUserId = user._id.toString();
    } else {
      // Empty allowCredentials triggers browser discoverable passkey picker
      delete req.session.webAuthnUserId;
    }

    const options = await generateAuthenticationOptions({
      rpID: RP_ID,
      allowCredentials,
      userVerification: 'required'
    });

    req.session.webAuthnChallenge = options.challenge;
    return ResponseHandler.success(res, options, 'Authentication options generated');
  } catch (err) {
    next(err);
  }
};

// 4. AUTHENTICATION: Verify assertion and establish Passport session
exports.verifyLogin = async (req, res, next) => {
  try {
    const expectedChallenge = req.session.webAuthnChallenge;
    const expectedUserId = req.session.webAuthnUserId;
    delete req.session.webAuthnChallenge;
    delete req.session.webAuthnUserId;

    if (!expectedChallenge) {
      return ResponseHandler.error(res, 'Biometric login session expired. Please try again.', 400);
    }

    const credentialRecord = await WebAuthnCredential.findOne({ credentialID: req.body.id });
    if (!credentialRecord) {
      return ResponseHandler.error(res, 'Unrecognized biometric credential.', 401);
    }

    if (expectedUserId && credentialRecord.userId.toString() !== expectedUserId) {
      return ResponseHandler.error(res, 'Credential does not match requested account.', 401);
    }

    const user = await User.findOne({ _id: credentialRecord.userId, isDeleted: false });
    if (!user) {
      return ResponseHandler.error(res, 'Account not found or inactive.', 401);
    }

    const verification = await verifyAuthenticationResponse({
      response: req.body,
      expectedChallenge,
      expectedOrigin: RP_ORIGIN,
      expectedRPID: RP_ID,
      credential: {
        id: credentialRecord.credentialID,
        // Convert Mongoose Buffer back to Uint8Array expected by SimpleWebAuthn
        publicKey: new Uint8Array(credentialRecord.publicKey),
        counter: credentialRecord.counter,
        transports: credentialRecord.transports
      },
      requireUserVerification: true
    });

    if (!verification.verified) {
      return ResponseHandler.error(res, 'Biometric authentication failed.', 401);
    }

    credentialRecord.counter = verification.authenticationInfo.newCounter;
    credentialRecord.lastUsedAt = new Date();
    await credentialRecord.save();

    // Establish standard Passport session (mirrors authController.postLogin)
    req.logIn(user, async (err) => {
      if (err) return next(err);

      await AuditService.log('LOGIN_BIOMETRIC', 'User', user._id, user, null, null, req.ip, req.headers['user-agent']);

      return ResponseHandler.success(
        res,
        { role: user.role, redirectUrl: `/${user.role.toLowerCase()}/dashboard` },
        'Logged in successfully'
      );
    });
  } catch (err) {
    return ResponseHandler.error(res, err.message || 'Biometric authentication failed', 401);
  }
};