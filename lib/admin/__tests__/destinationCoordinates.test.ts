import { positionForForm } from '@/lib/admin/destinationCoordinates';

it.each([[undefined], [null], [{}], [{ lat: 30 }], [{ lat: 0, lng: 0 }], [{ lat: null, lng: null }]])('leaves the form empty for %j', (position) => {
  expect(positionForForm(position)).toBeUndefined();
});

it('keeps a real position, also one on the equator or the meridian', () => {
  expect(positionForForm({ lat: 24.0889, lng: 32.8998 })).toEqual({ lat: 24.0889, lng: 32.8998 });
  expect(positionForForm({ lat: 0, lng: 32 })).toEqual({ lat: 0, lng: 32 });
});
