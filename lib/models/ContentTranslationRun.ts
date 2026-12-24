import mongoose, { Schema, type Model } from 'mongoose';

// The latest automatic translation of one tour or destination, so staff can be
// told when it did not finish. Kept beside the content, never inside it: the
// content documents are public and are saved back whole by the editors.
export interface IContentTranslationRun {
  /** `tour:<id>` or `destination:<id>`: one row per item, the latest run wins. */
  _id: string;
  /** Which run owns the row; an older run finishing late must not overwrite it. */
  token: string;
  state: 'running' | 'done' | 'failed';
  failedLocales: string[];
  startedAt: Date;
  /** English still waiting for a translation, by language, so a later save can finish it. */
  due?: Record<string, string[]>;
}

const ContentTranslationRunSchema = new Schema<IContentTranslationRun>({
  _id: { type: String, required: true },
  token: { type: String, required: true },
  state: { type: String, enum: ['running', 'done', 'failed'], required: true },
  failedLocales: { type: [String], default: [] },
  startedAt: { type: Date, required: true },
  due: { type: Schema.Types.Mixed },
});

const ContentTranslationRun: Model<IContentTranslationRun> =
  (mongoose.models.ContentTranslationRun as Model<IContentTranslationRun>)
  || mongoose.model<IContentTranslationRun>('ContentTranslationRun', ContentTranslationRunSchema);

export default ContentTranslationRun;
