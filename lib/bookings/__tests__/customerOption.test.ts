/** @jest-environment node */
import { customerOption, customerTour } from '@/lib/bookings/customerTour';

const tour = {
  _id: 't', title: 'Philae', bookingOptions: [{ label: 'Shared' }, { label: 'Private' }],
  translations: { ar: { title: 'فيلة', bookingOptions: [{ label: 'مشتركة' }, { label: 'خاصة' }] }, de: { bookingOptions: [{ label: '' }] } },
};
const booked = { id: 'option-1', title: 'Private', price: 97 };

it('names the booked option in the page language and changes nothing else', () => {
  expect(customerOption(booked, tour, 'ar')).toEqual({ ...booked, title: 'خاصة' });
  expect(customerOption(booked, tour, 'en')).toBe(booked);
});

it('keeps the booked name when there is no translation, the option was renamed, or the trip is gone', () => {
  expect(customerOption(booked, tour, 'de')).toBe(booked);
  expect(customerOption({ title: 'Old name' }, tour, 'ar')).toEqual({ title: 'Old name' });
  expect(customerOption(booked, null, 'ar')).toBe(booked);
  expect(customerOption(undefined, tour, 'ar')).toBeUndefined();
});

it('the trip itself goes out without its option list or translations', () => {
  expect(customerTour(tour, 'ar')).toEqual({ _id: 't', id: 't', title: 'فيلة' });
});
