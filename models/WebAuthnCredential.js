const mongoose = require('mongoose');

const webAuthnCredentialSchema = new mongoose.Schema({
  userId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    required: true,
    index: true
  },
  credentialID: {
    type: String, // Base64URL string
    required: true,
    unique: true
  },
  publicKey: {
    type: Buffer, // Stored as binary Buffer in MongoDB
    required: true
  },
  counter: {
    type: Number,
    required: true,
    default: 0
  },
  deviceType: {
    type: String, // 'singleDevice' | 'multiDevice'
    default: 'singleDevice'
  },
  backedUp: {
    type: Boolean,
    default: false
  },
  transports: {
    type: [String], // e.g., ['internal', 'hybrid']
    default: []
  },
  deviceName: {
    type: String,
    default: 'Biometric Device'
  },
  lastUsedAt: {
    type: Date
  }
}, { timestamps: true });

module.exports = mongoose.model('WebAuthnCredential', webAuthnCredentialSchema);