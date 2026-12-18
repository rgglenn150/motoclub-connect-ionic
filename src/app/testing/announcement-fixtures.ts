import { Announcement, AnnouncementComment, AnnouncementFeedPage } from '../models/announcement.model';

/** Test data for spec 017 specs. Imported by specs only. */
export const makeAnnouncement = (id: string, extra: Partial<Announcement> = {}): Announcement => ({
  _id: id,
  club: 'c1',
  title: `Title ${id}`,
  content: `Content ${id}`,
  pinned: false,
  pinnedAt: null,
  editedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  createdBy: { _id: 'u1', username: 'alice' },
  commentCount: 0,
  latestComments: [],
  canManage: false,
  ...extra,
});

export const makeComment = (id: string, extra: Partial<AnnouncementComment> = {}): AnnouncementComment => ({
  _id: id,
  announcement: 'a1',
  user: { _id: 'u2', username: 'bob' },
  text: `Comment ${id}`,
  createdAt: '2026-12-01T11:00:00.000Z',
  canDelete: false,
  ...extra,
});

export const makeFeedPage = (extra: Partial<AnnouncementFeedPage> = {}): AnnouncementFeedPage => ({
  pinned: [],
  announcements: [],
  nextCursor: null,
  ...extra,
});
