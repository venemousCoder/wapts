const mongoose = require('mongoose');

const degreeClassBandSchema = new mongoose.Schema({
  className: {
    type: String,
    required: true,
    trim: true
  },
  minCGPA: {
    type: Number,
    required: true,
    min: 0
  },
  maxCGPA: {
    type: Number,
    required: true,
    min: 0
  },
  description: {
    type: String,
    trim: true
  }
}, { _id: false });

const degreeClassSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true
  },
  institution: {
    type: String,
    required: true,
    trim: true,
    default: 'National Universities Commission (NUC)'
  },
  country: {
    type: String,
    required: true,
    trim: true,
    default: 'Nigeria'
  },
  scaleMax: {
    type: Number,
    required: true,
    default: 5.0,
    min: 0
  },
  classes: {
    type: [degreeClassBandSchema],
    required: true,
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: 'Degree class scheme must contain at least one classification band.'
    }
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, { timestamps: true });

module.exports = mongoose.model('DegreeClass', degreeClassSchema);
