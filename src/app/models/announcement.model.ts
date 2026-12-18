/**
 * Club announcements (spec 017). Mirrors
 * specs/017-club-announcements/contracts/announcements.md: the backend owns it.
 */

/** Who posted or commented. A deleted account is { _id: null, username: 'Former member' }. */
export interface AnnouncementPerson {
  _id: string | null;
  username: string;
}

export interface AnnouncementComment {
  _id: string;
  announcement: string;
  user: AnnouncementPerson;
  text: string;
  createdAt: string;
  /** The viewer wrote it or is a club admin. A hint only: the backend decides. */
  canDelete: boolean;
}

export interface Announcement {
  _id: string;
  club: string;
  title: string;
  content: string;
  pinned: boolean;
  pinnedAt: string | null;
  /** Set only when the title or text changed. */
  editedAt: string | null;
  createdAt: string;
  createdBy: AnnouncementPerson;
  commentCount: number;
  /** Up to 3, oldest first. Empty on the single-announcement response. */
  latestComments: AnnouncementComment[];
  /** The viewer is a club admin. A hint only: the backend decides. */
  canManage: boolean;
}

export interface AnnouncementFeedPage {
  /** All pinned announcements on the first page, newest pin first; [] on later pages. */
  pinned: Announcement[];
  /** Unpinned, newest first. */
  announcements: Announcement[];
  /** Pass back as `before` for the next page; null when there are no more. */
  nextCursor: string | null;
}

export interface AnnouncementDetail {
  announcement: Announcement;
  /** Every comment, oldest first. */
  comments: AnnouncementComment[];
}

export interface AnnouncementInput {
  title: string;
  content: string;
}

export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_CONTENT_MAX = 2000;
export const ANNOUNCEMENT_COMMENT_MAX = 500;
