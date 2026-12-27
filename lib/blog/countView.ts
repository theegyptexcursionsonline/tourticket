import type { Types } from 'mongoose';
import Blog from '@/lib/models/Blog';

/**
 * One more reader. Not an edit: with the usual timestamps every visit told search engines the
 * article had been changed that moment (`article:modified_time`, `dateModified`).
 */
export const countBlogView = (id: Types.ObjectId | string) =>
  Blog.updateOne({ _id: id }, { $inc: { views: 1 } }, { timestamps: false });
