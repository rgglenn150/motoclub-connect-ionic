import { of, throwError } from 'rxjs';
import { ClubHomePage } from './club-home.page';

/**
 * Spec 016 US1: after Add Collection saves, open the new collection.
 * Built without TestBed (research R4): the page's TestBed setup is broken (backlog).
 */
describe('ClubHomePage saveCollection (spec 016)', () => {
  let page: ClubHomePage;
  let router: jasmine.SpyObj<any>;
  let location: jasmine.SpyObj<any>;
  let collectionService: jasmine.SpyObj<any>;

  const form = { name: 'December dues', description: 'Monthly', targetAmount: 5000, visibility: 'public' as const };

  beforeEach(() => {
    router = jasmine.createSpyObj('Router', ['navigate']);
    location = jasmine.createSpyObj('Location', ['back']);
    collectionService = jasmine.createSpyObj('CollectionService', ['createCollection']);
    const stub = {} as any;
    page = new ClubHomePage(
      stub, router, stub, stub, stub, stub, stub, stub, stub, stub, stub, collectionService, location
    );
    page.clubId = 'club1';
    page.collections = [{ _id: 'old' } as any];
    page.collectionForm = { ...form };
    // The dialog was opened, so its history marker is in place.
    page.showAddCollectionModal = true;
    (page as any).pushedModalHistoryState = true;
  });

  it('opens the new collection, replacing the dialog history entry (FR-001, FR-006)', () => {
    collectionService.createCollection.and.returnValue(of({ collection: { _id: 'new1', name: form.name } }));

    page.saveCollection();

    expect(router.navigate).toHaveBeenCalledOnceWith(
      ['/clubs', 'club1', 'collection', 'new1'],
      { replaceUrl: true }
    );
    expect(location.back).not.toHaveBeenCalled();
    expect((page as any).pushedModalHistoryState).toBeFalse();
    expect(page.showAddCollectionModal).toBeFalse();
    expect(page.isSavingCollection).toBeFalse();
  });

  it('puts the new collection at the top of the club list (FR-002)', () => {
    collectionService.createCollection.and.returnValue(of({ collection: { _id: 'new1', name: form.name } }));

    page.saveCollection();

    expect(page.collections.map((c: any) => c._id)).toEqual(['new1', 'old']);
  });

  it('closes the dialog as before and stays put when the response has no id (FR-008)', () => {
    collectionService.createCollection.and.returnValue(of({ collection: { name: form.name } }));

    page.saveCollection();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(location.back).toHaveBeenCalledTimes(1);
    expect(page.showAddCollectionModal).toBeFalse();
  });

  it('keeps the dialog open with what was typed when saving fails (FR-007)', () => {
    collectionService.createCollection.and.returnValue(throwError(() => new Error('offline')));

    page.saveCollection();

    expect(router.navigate).not.toHaveBeenCalled();
    expect(location.back).not.toHaveBeenCalled();
    expect(page.showAddCollectionModal).toBeTrue();
    expect(page.collectionForm).toEqual(form);
    expect(page.isSavingCollection).toBeFalse();
  });
});
