import { TestBed } from '@angular/core/testing';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideHttpClient } from '@angular/common/http';
import { environment } from 'src/environments/environment';
import { AnnouncementService } from './announcement.service';

// Spec 017: every announcement call goes through this service (CLAUDE.md).
describe('AnnouncementService (spec 017)', () => {
  let service: AnnouncementService;
  let http: HttpTestingController;
  const base = `${environment.apiUrl}/announcement`;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    service = TestBed.inject(AnnouncementService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('loads the first feed page', () => {
    service.getFeed('c1').subscribe();
    const req = http.expectOne((r) => r.url === `${base}/club/c1`);
    expect(req.request.method).toBe('GET');
    expect(req.request.params.has('before')).toBeFalse();
    req.flush({ pinned: [], announcements: [], nextCursor: null });
  });

  it('loads a later page with the cursor and a limit', () => {
    service.getFeed('c1', 'abc+/=', 10).subscribe();
    const req = http.expectOne((r) => r.url === `${base}/club/c1`);
    expect(req.request.params.get('before')).toBe('abc+/=');
    expect(req.request.params.get('limit')).toBe('10');
    req.flush({ pinned: [], announcements: [], nextCursor: null });
  });

  it('loads one announcement', () => {
    service.getAnnouncement('a1').subscribe();
    expect(http.expectOne(`${base}/a1`).request.method).toBe('GET');
  });

  it('posts an announcement', () => {
    service.create('c1', { title: 'T', content: 'C' }).subscribe();
    const req = http.expectOne(`${base}/create`);
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ club: 'c1', title: 'T', content: 'C' });
  });

  it('edits an announcement', () => {
    service.update('a1', { title: 'T', content: 'C' }).subscribe();
    const req = http.expectOne(`${base}/a1`);
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ title: 'T', content: 'C' });
  });

  it('pins and unpins', () => {
    service.setPinned('a1', true).subscribe();
    const req = http.expectOne(`${base}/a1/pin`);
    expect(req.request.method).toBe('PATCH');
    expect(req.request.body).toEqual({ pinned: true });
  });

  it('deletes an announcement', () => {
    service.delete('a1').subscribe();
    expect(http.expectOne(`${base}/a1`).request.method).toBe('DELETE');
  });

  it('adds and deletes comments', () => {
    service.addComment('a1', 'hi').subscribe();
    const add = http.expectOne(`${base}/a1/comments`);
    expect(add.request.method).toBe('POST');
    expect(add.request.body).toEqual({ text: 'hi' });

    service.deleteComment('a1', 'k1').subscribe();
    expect(http.expectOne(`${base}/a1/comments/k1`).request.method).toBe('DELETE');
  });

  it('announces each change so an open feed can apply it', () => {
    const seen: string[] = [];
    service.changes$.subscribe((c) => seen.push(c.type));

    service.update('a1', { title: 'T' }).subscribe();
    http.expectOne(`${base}/a1`).flush({ announcement: { _id: 'a1' } });
    service.setPinned('a1', true).subscribe();
    http.expectOne(`${base}/a1/pin`).flush({ announcement: { _id: 'a1' } });
    service.addComment('a1', 'hi').subscribe();
    http.expectOne(`${base}/a1/comments`).flush({ comment: { _id: 'k1' }, commentCount: 1 });
    service.deleteComment('a1', 'k1').subscribe();
    http.expectOne(`${base}/a1/comments/k1`).flush({ success: true, commentCount: 0 });
    service.delete('a1').subscribe();
    http.expectOne(`${base}/a1`).flush({ success: true });

    expect(seen).toEqual(['saved', 'saved', 'commentAdded', 'commentDeleted', 'deleted']);
  });

  it('announces nothing when a request fails', () => {
    const seen: string[] = [];
    service.changes$.subscribe((c) => seen.push(c.type));
    service.delete('a1').subscribe({ error: () => undefined });
    http.expectOne(`${base}/a1`).flush({ message: 'nope' }, { status: 403, statusText: 'Forbidden' });
    expect(seen).toEqual([]);
  });
});
