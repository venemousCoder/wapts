const mongoose = require('mongoose');

const gradeBandSchema = new mongoose.Schema({
  letterGrade: {
    type: String,
    required: true,
    trim: true,
    uppercase: true
  },
  minScore: {
    type: Number,
    required: true,
    min: 0
  },
  maxScore: {
    type: Number,
    required: true,
    min: 0
  },
  gradePoint: {
    type: Number,
    required: true,
    min: 0
  },
  description: {
    type: String,
    trim: true
  }
}, { _id: false });

const gradeScaleSchema = new mongoose.Schema({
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
  grades: {
    type: [gradeBandSchema],
    required: true,
    validate: {
      validator: (arr) => Array.isArray(arr) && arr.length > 0,
      message: 'Grade scale must contain at least one grade band.'
    }
  },
  isActive: {
    type: Boolean,
    default: true
  }
}, { timestamps: true });

module.exports = mongoose.model('GradeScale', gradeScaleSchema);
