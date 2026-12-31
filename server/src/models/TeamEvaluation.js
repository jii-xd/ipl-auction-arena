import mongoose from 'mongoose';

const { Schema } = mongoose;

const dimensionScoreSchema = new Schema(
  {
    key: { type: String, required: true },
    label: { type: String, required: true },
    score: { type: Number, required: true, min: 0, max: 10 },
    summary: { type: String, required: true }
  },
  { _id: false }
);

const franchiseEvaluationSchema = new Schema(
  {
    franchise: { type: Schema.Types.ObjectId, ref: 'Franchise', required: true },
    franchiseName: { type: String, required: true },
    shortName: { type: String, default: '' },
    overallScore: { type: Number, required: true },
    rank: { type: Number, required: true },
    dimensions: { type: [dimensionScoreSchema], default: [] },
    strengths: { type: [String], default: [] },
    weaknesses: { type: [String], default: [] },
    improvements: { type: [String], default: [] },
    reasoning: { type: String, required: true },
    metricsSnapshot: { type: Schema.Types.Mixed, default: {} }
  },
  { _id: false }
);

const teamEvaluationSchema = new Schema(
  {
    room: { type: Schema.Types.ObjectId, ref: 'AuctionRoom', required: true, index: true },
    franchise: { type: Schema.Types.ObjectId, ref: 'Franchise', default: null },
    scope: { type: String, enum: ['all', 'franchise'], required: true },
    target: { type: String, enum: ['squad', 'playing_xi'], required: true },
    provider: { type: String, default: 'structured-rubric-engine' },
    promptUsed: { type: String, required: true },
    results: { type: [franchiseEvaluationSchema], default: [] },
    comparisonSummary: { type: String, default: '' },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', required: true }
  },
  { timestamps: true }
);

teamEvaluationSchema.index({ room: 1, createdAt: -1 });

export const TeamEvaluation = mongoose.model('TeamEvaluation', teamEvaluationSchema);
