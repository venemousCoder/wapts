const DegreeClass = require('../models/DegreeClass');
const Classification = require('../models/Classification');
const { DEFAULT_DEGREE_CLASS } = require('../config/gradeScale');

class ClassificationService {
  async getActiveDegreeClassScheme() {
    const scheme = await DegreeClass.findOne({
      isActive: true,
      classes: { $exists: true, $not: { $size: 0 } }
    }).sort({ updatedAt: -1 }).lean();

    return scheme || null;
  }

  async getActiveClassifications() {
    const scheme = await this.getActiveDegreeClassScheme();
    if (scheme && Array.isArray(scheme.classes) && scheme.classes.length > 0) {
      return [...scheme.classes]
        .sort((a, b) => b.minCGPA - a.minCGPA)
        .map((band) => ({
          name: band.className,
          className: band.className,
          minimumCGPA: band.minCGPA,
          maximumCGPA: band.maxCGPA,
          minCGPA: band.minCGPA,
          maxCGPA: band.maxCGPA,
          description: band.description
        }));
    }

    // Legacy fallback: flat Classification documents
    const legacyClassifications = await Classification.find({ isActive: true })
      .sort({ minimumCGPA: -1 })
      .lean();
    if (legacyClassifications.length > 0) {
      return legacyClassifications;
    }

    // Fallback to canonical NUC 5.0 degree classification bands
    return DEFAULT_DEGREE_CLASS.classes.map((band) => ({
      name: band.className,
      className: band.className,
      minimumCGPA: band.minCGPA,
      maximumCGPA: band.maxCGPA,
      minCGPA: band.minCGPA,
      maxCGPA: band.maxCGPA,
      description: band.description
    }));
  }

  async determineClassification(cgpa) {
    const classifications = await this.getActiveClassifications();

    for (const cls of classifications) {
      const min = cls.minCGPA ?? cls.minimumCGPA;
      const max = cls.maxCGPA ?? cls.maximumCGPA;
      if (cgpa >= min && cgpa <= max) {
        return cls.name || cls.className;
      }
    }

    return 'Unclassified';
  }

  async getRemainingCGPAForNextClassification(cgpa) {
    const classifications = await this.getActiveClassifications();

    // Classifications are sorted descending by minimumCGPA
    // Find the first classification where minimumCGPA is greater than current cgpa
    for (let i = classifications.length - 1; i >= 0; i--) {
      const cls = classifications[i];
      const min = cls.minCGPA ?? cls.minimumCGPA;
      if (min > cgpa) {
        return parseFloat((min - cgpa).toFixed(2));
      }
    }

    return 0; // Already at the highest classification
  }
}

module.exports = new ClassificationService();
