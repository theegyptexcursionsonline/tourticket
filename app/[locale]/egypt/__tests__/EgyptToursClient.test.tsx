import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import React from 'react'
import { render, screen } from '@testing-library/react'
import EgyptToursClient from '../EgyptToursClient'
import texts from '@/content/pages/en.json'

jest.mock('@/hooks/useSettings', () => ({
  useSettings: () => ({
    formatPrice: (price: number) => `$${price.toFixed(2)}`,
    t: (key: string) => key,
  }),
}))

jest.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => (key: string) => key }))
jest.mock('@/contexts/WishlistContext', () => ({
  useWishlist: () => ({ addToWishlist: jest.fn(), removeFromWishlist: jest.fn(), isWishlisted: () => false }),
}))

jest.mock('@/components/BookingSidebar', () => {
  return function MockBookingSidebar() {
    return null
  }
})

describe('EgyptToursClient', () => {
  const tour = {
    _id: 'tour-1',
    title: 'Cairo Test Tour',
    slug: 'cairo-test-tour',
    image: '/images/cairo.jpg',
    duration: '4 hours',
    rating: 4.8,
    bookings: 0,
    originalPrice: 100,
    discountPrice: 80,
    tags: [],
  }

  it('does not publish a zero-booking label', () => {
    render(<EgyptToursClient tours={[tour] as never} text={texts.egypt} />)

    expect(screen.getByText('Cairo Test Tour')).toBeInTheDocument()
    expect(screen.queryByText(/0 booked/i)).not.toBeInTheDocument()
    expect(screen.getByText('4 hours')).toBeInTheDocument()
  })

  it('shows a score only when reviews back it', () => {
    const { rerender } = render(<EgyptToursClient tours={[tour] as never} text={texts.egypt} />)
    expect(screen.queryByText('4.8')).not.toBeInTheDocument()
    rerender(<EgyptToursClient tours={[{ ...tour, reviewCount: 3 }] as never} text={texts.egypt} />)
    expect(screen.getByText('4.8')).toBeInTheDocument()
  })

  it('has no link to a page that does not exist', () => {
    const page = ['EgyptHeroClient.tsx', 'EgyptToursClient.tsx', 'page.tsx'].map((file) => readFileSync(join(process.cwd(), 'app/[locale]/egypt', file), 'utf8')).join('')
    expect(page).not.toMatch(/egypt-video|egypt-booking/)
    expect(Array.from(page.matchAll(/href=\"([^\"]+)\"/g), ([, href]) => href)).toEqual(['/tours', '/tours', '/tours'])
  })
})
