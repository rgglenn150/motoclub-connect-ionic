import { TestBed } from '@angular/core/testing';
import { HttpClientTestingModule, HttpTestingController } from '@angular/common/http/testing';
import { ClubService } from './club.service';

describe('ClubService', () => {
  let service: ClubService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [HttpClientTestingModule],
    });
    service = TestBed.inject(ClubService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  // Spec 012: the Events tab asks only for the clubs the user administers.
  describe('getMyClubsPaginated', () => {
    it('sends role=admin when asked for admin clubs', () => {
      service.getMyClubsPaginated(1, 20, '', 'members', 'admin').subscribe();
      const req = httpMock.expectOne((r) => r.url.endsWith('/club/my'));
      expect(req.request.params.get('role')).toBe('admin');
      req.flush({ message: 'ok', clubs: [], total: 0, page: 1, totalPages: 0 });
    });

    it('sends no role by default', () => {
      service.getMyClubsPaginated(1, 20).subscribe();
      const req = httpMock.expectOne((r) => r.url.endsWith('/club/my'));
      expect(req.request.params.has('role')).toBeFalse();
      req.flush({ message: 'ok', clubs: [], total: 0, page: 1, totalPages: 0 });
    });
  });
});
