import { FormBuilder } from '@angular/forms';
import { of, throwError } from 'rxjs';
import { CreateClubPage } from './create-club.page';

/**
 * Spec 016 US3: after a club is created, open it.
 * Built without TestBed (research R4): the page's TestBed setup is broken (backlog).
 */
describe('CreateClubPage after creating (spec 016)', () => {
  let page: CreateClubPage;
  let router: jasmine.SpyObj<any>;
  let clubService: jasmine.SpyObj<any>;
  let toastService: jasmine.SpyObj<any>;

  beforeEach(() => {
    router = jasmine.createSpyObj('Router', ['navigate']);
    clubService = jasmine.createSpyObj('ClubService', ['createClub', 'uploadClubLogo']);
    toastService = jasmine.createSpyObj('ToastService', ['presentToast']);
    page = new CreateClubPage(new FormBuilder(), clubService, toastService, router);
    page.ngOnInit();
    page.createClubForm.patchValue({ name: 'Iloilo Riders', description: 'Weekend rides around Iloilo', isPrivate: true });
  });

  const withLogo = () => ((page as any).selectedLogoFile = new File(['x'], 'logo.png'));

  it('opens the new club when there is no logo (FR-004, FR-006)', () => {
    clubService.createClub.and.returnValue(of({ _id: 'c1' }));

    page.registerClub();

    expect(toastService.presentToast).toHaveBeenCalledWith('Club created successfully!', 'top', 2000);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/clubs', 'c1'], { replaceUrl: true });
    expect(page.isLoading).toBeFalse();
  });

  it('opens the new club after its logo uploads (FR-004)', () => {
    withLogo();
    clubService.createClub.and.returnValue(of({ id: 'c1' }));
    clubService.uploadClubLogo.and.returnValue(of({}));

    page.registerClub();

    expect(clubService.uploadClubLogo).toHaveBeenCalledWith('c1', jasmine.any(File));
    expect(toastService.presentToast).toHaveBeenCalledWith('Club created and logo uploaded!', 'top', 2000);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/clubs', 'c1'], { replaceUrl: true });
  });

  it('still opens the new club when the logo upload fails, with the existing message (FR-005)', () => {
    withLogo();
    clubService.createClub.and.returnValue(of({ _id: 'c1' }));
    clubService.uploadClubLogo.and.returnValue(throwError(() => new Error('upload failed')));

    page.registerClub();

    expect(toastService.presentToast).toHaveBeenCalledWith('Club created, but logo upload failed.', 'top', 3000);
    expect(router.navigate).toHaveBeenCalledOnceWith(['/clubs', 'c1'], { replaceUrl: true });
  });

  it('falls back to the app home when the response has no id (FR-008)', () => {
    clubService.createClub.and.returnValue(of({}));

    page.registerClub();

    expect(router.navigate).toHaveBeenCalledOnceWith(['/home'], { replaceUrl: true });
  });

  it('stays on the form with the existing message when creating fails (FR-007)', () => {
    clubService.createClub.and.returnValue(throwError(() => ({ status: 500 })));

    page.registerClub();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(toastService.presentToast).toHaveBeenCalledWith('Error creating club. Please try again.', 'top', 3000);
    expect(page.createClubForm.get('name')?.value).toBe('Iloilo Riders');
  });
});
