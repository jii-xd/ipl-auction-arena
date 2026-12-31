import mongoose from 'mongoose';

const { Schema } = mongoose;

const userSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['organizer', 'owner', 'spectator'], default: 'spectator' },
    avatar: { type: String, default: '' },
    favoriteTeam: { type: String, default: '' },
    bio: { type: String, default: '', maxlength: 300 }
  },
  { timestamps: true }
);

userSchema.index({ role: 1 });

export const User = mongoose.model('User', userSchema);
