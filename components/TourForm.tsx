'use client';

import React, { useEffect, useMemo, useState, useRef } from 'react';
import ReadFailed from '@/components/admin/ReadFailed';
import BookingCutoffFields from '@/components/admin/BookingCutoffFields';
import { isMissingMainImage, MAIN_IMAGE_REQUIRED_MESSAGE } from '@/lib/admin/tourMainImage';
import { cutoffAwareTourPayload, isValidBookingCutoff } from '@/lib/bookings/bookingCutoff';
import { useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import toast from 'react-hot-toast';
import { useSettings } from '@/hooks/useSettings';
import { URL_TYPE_LABELS, contentPath, selectableUrlTypes, type UrlType } from '@/lib/content/contentUrl';
import { bookingOptionUnitLabel } from '@/lib/bookings/bookingOptionLabels';
import {
    Loader2,
    XCircle,
    ChevronDown,
    ChevronUp,
    X,
    Plus,
    Image as ImageIcon,
    Check,
    Copy,
    Calendar,
    Clock,
    HelpCircle,
    Settings,
    MapPin,
    Tag,
    Star,
    Euro,
    DollarSign,
    Users,
    Timer,
    Mountain,
    Eye,
    FileText,
    Sparkles,
    Camera,
    Grid3x3,
    Info,
    Globe,
    UploadCloud,
    Trash2,
    CreditCard,
    Zap,
    Map,
    Edit,
    PlusCircle,
    Minus,
    Percent
} from 'lucide-react';
import TranslationEditor from '@/components/admin/TranslationEditor';
import TranslationRunNotice, { watchTranslation } from '@/components/admin/TranslationRunNotice';
import TourStructuredTranslationEditor from '@/components/admin/TourStructuredTranslationEditor';
import { tourTranslationFields, normalizeTranslations } from '@/lib/i18n/translationFields';
import Image from 'next/image';
import { isRecord } from './componentTypes';
import SearchableCheckboxList from '@/components/admin/SearchableCheckboxList';
import ImageSeoFields from '@/components/admin/ImageSeoFields';
import { uploadImageFiles } from '@/lib/admin/uploadImages';
import { ensureImageMetadata, type ImageMetadata } from '@/lib/content/imageMetadata';
import { applyDiscountPercent } from '@/lib/pricing/effectivePrice';
import { pruneBookingOptionTimeSlots } from '@/lib/pricing/bookingOptionSlots';
import UnpricedOptionsWarning from '@/components/admin/UnpricedOptionsWarning';
import { unpricedOptionsMessage } from '@/lib/admin/unpricedBookingOptions';
import ContentNavigationFields from '@/components/admin/ContentNavigationFields';
import type { ParentPageValue } from '@/lib/content/contentNavigation';
import { practicalDefaultText, type PracticalDefaultKey } from '@/lib/tours/practicalDefaults';
import { defaultMinCapacity, isUnitPricedType, minCapacityRequired, unitSlotPriceIssue } from '@/lib/bookings/unitPricing';

// --- Interface Definitions ---
interface Category {
    _id: string;
    name: string;
}

interface Destination {
    _id: string;
    name: string;
    slug?: string;
    duplicateIds?: string[];
    duplicateCount?: number;
    tourCount?: number;
}

interface AttractionInterest {
    _id: string;
    title: string;
    slug: string;
    pageType: 'attraction' | 'category';
}

interface TimeSlot {
    time: string;
    capacity: number;
    price?: number;
    guestPrices?: { child?: number; infant?: number };
}

interface Availability {
    type: string;
    slots?: TimeSlot[];
    availableDays?: number[];
}

interface GuestPriceInput {
    adult?: number | string;
    child: number | string;
    infant: number | string;
}

interface BookingOption {
    pricingKey?: string;
    clientKey?: string;
    type: string;
    label: string;
    price: number | string;
    minCapacity?: number | string;
    maxCapacity?: number | string;
    guestPrices?: GuestPriceInput;
    description?: string;
    originalPrice?: number | string;
    duration?: string;
    languages?: string[];
    highlights?: string[];
    groupSize?: string;
    difficulty?: string;
    badge?: string;
    discount?: number;
    isRecommended?: boolean;
    applyTourDiscount?: boolean;
    timeSlots?: Array<{ time: string; capacity?: number; price?: number; guestPrices?: { child?: number; infant?: number } }>;
}

interface ItineraryItem {
    day: number;
    title: string;
    description: string;
    icon?: string;
    time?: string;
    duration?: string;
    location?: string;
    coordinates?: { lat?: number | string; lng?: number | string };
    includes?: string[];
}

interface FAQ {
    question: string;
    answer: string;
}

interface AddOn {
    _id?: string;
    name: string;
    description?: string;
    price: number;
    category?: string;
    pricingMethod?: 'per_unit' | 'per_person';
    groupKey?: string;
    groupTitle?: string;
    bookingOptionKeys?: string[];
}

interface TourFormData {
    bookingCutoffMinutes: number;
    title: string;
    slug: string;
    urlType: UrlType;
    breadcrumbLabel: string;
    parentPage: ParentPageValue | null;
    description: string;
    longDescription: string;
    duration: string;
    discountPrice: string | number;
    discountPercent: string | number;
    revenueGuestPrices?: GuestPriceInput;
    destination: string;
    category: string[];
    image: string;
    images: string[];
    imageMetadata: ImageMetadata[];
    highlights: string[];
    includes: string[];
    tags: string;
    isFeatured: boolean;
    isPublished: boolean;
    difficulty: string;
    maxGroupSize: number | string;
    whatsIncluded: string[];
    whatsNotIncluded: string[];
    whatToBring: string[];
    whatToWear: string[];
    physicalRequirements: string;
    accessibilityInfo: string[];
    meetingPoint: string;
    transportationDetails: string;
    mealInfo: string;
    weatherPolicy: string;
    photoPolicy: string;
    tipPolicy: string;
    healthSafety: string[];
    culturalInfo: string[];
    seasonalVariations: string;
    localCustoms: string[];
    notSuitableFor: string[];
    needToKnow: string[];
    itinerary: ItineraryItem[];
    faqs: FAQ[];
    bookingOptions: BookingOption[];
    availability: Availability;
    addOns: AddOn[];
    attractions?: string[];
    interests?: string[];
    metaTitle?: string;
    metaDescription?: string;
    keywords?: string | string[];
    translations: Record<string, Record<string, unknown>>;
}

const hasPartialGuestPrices = (prices?: GuestPriceInput) => {
    if (!prices) return false;
    const childPresent = String(prices.child ?? '').trim() !== '';
    const infantPresent = String(prices.infant ?? '').trim() !== '';
    return childPresent !== infantPresent;
};

const normalizeGuestPrices = (adult: number | string, prices?: GuestPriceInput) => {
    if (!prices || hasPartialGuestPrices(prices)) return undefined;
    if (String(prices.child ?? '').trim() === '' || String(prices.infant ?? '').trim() === '') return undefined;
    const normalized = {
        adult: Number(adult),
        child: Number(prices.child),
        infant: Number(prices.infant),
    };
    return Object.values(normalized).every((value) => Number.isFinite(value) && value >= 0) ? normalized : undefined;
};

interface Tour extends Omit<Partial<TourFormData>, 'destination' | 'category' | 'attractions' | 'interests'> {
    _id?: string;
    faq?: FAQ[];
    price?: number;
    destination?: unknown;
    category?: unknown;
    attractions?: unknown[];
    interests?: unknown[];
}

const getReferenceId = (value: unknown): string => {
    if (typeof value === 'string') return value;
    if (!isRecord(value)) return '';
    const id = value._id;
    return typeof id === 'string' ? id : id != null ? String(id) : '';
};

// --- Helper Components ---
const FormLabel = ({ children, icon: Icon, required = false }: {
    children: React.ReactNode;
    icon?: React.ComponentType<{ className?: string }>;
    required?: boolean;
}) => (
    <div className="flex items-center gap-2 mb-3">
        {Icon && <Icon className="h-4 w-4 text-indigo-500" />}
        <label className="text-sm font-semibold text-slate-700">
            {children}
            {required && <span className="text-red-500 text-xs ml-1">*</span>}
        </label>
    </div>
);

const SmallHint = ({ children, className = "" }: { children: React.ReactNode; className?: string }) => (
    <p className={`mt-2 text-xs text-slate-500 ${className}`}>{children}</p>
);

const ContentTextarea = ({
    label,
    value,
    onChange,
    placeholder,
    list = false,
    defaultKey,
}: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    placeholder: string;
    list?: boolean;
    defaultKey?: PracticalDefaultKey;
}) => (
    <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
            <label className="text-sm font-semibold text-slate-700">{label}</label>
            {defaultKey ? (
                <button
                    type="button"
                    onClick={() => onChange(practicalDefaultText(defaultKey))}
                    aria-pressed={value.trim() === practicalDefaultText(defaultKey).trim()}
                    className="rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-50"
                >
                    Use recommended default
                </button>
            ) : null}
        </div>
        <textarea
            value={value}
            onChange={(event) => onChange(event.target.value)}
            rows={list ? 4 : 3}
            className={textareaBase}
            placeholder={placeholder}
        />
        {list && <SmallHint>Enter one item per line.</SmallHint>}
    </div>
);

const inputBase = "block w-full px-4 py-3 border border-slate-300 rounded-xl shadow-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent sm:text-sm disabled:bg-slate-50 disabled:cursor-not-allowed transition-all duration-200 font-medium text-slate-700";
const textareaBase = "block w-full px-4 py-3 border border-slate-300 rounded-xl shadow-sm placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent sm:text-sm disabled:bg-slate-50 disabled:cursor-not-allowed transition-all duration-200 font-medium text-slate-700 resize-vertical min-h-[100px]";

const TourTranslationHelp = ({ isDraft }: { isDraft: boolean }) => (
    <div className="rounded-2xl border border-indigo-100 bg-indigo-50/70 p-4 space-y-2">
        <p className="text-sm font-semibold text-slate-800">Translation scope</p>
        <p className="text-sm text-slate-700">
            This tab localizes the core tour copy used across listings and detail pages:
            title, descriptions, duration, highlights, includes, tags, SEO meta fields,
            plus structured itinerary, FAQ, booking option, and add-on content below.
        </p>
        {isDraft && (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                You can draft manual translations now. Auto-translate becomes available after the tour is saved the first time.
            </p>
        )}
    </div>
);

// --- Availability Manager Sub-Component ---
const AvailabilityManager = ({ availability, setAvailability, CurrencyIcon }: { availability: Availability, setAvailability: (data: Availability) => void, CurrencyIcon: React.ComponentType<{ className?: string }> }) => {
    
    const handleTypeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        setAvailability({ ...availability, type: e.target.value });
    };

    const handleSlotChange = (index: number, field: string, value: string | number | undefined) => {
        const newSlots = [...(availability.slots || [])];
        newSlots[index] = { ...newSlots[index], [field]: value };
        setAvailability({ ...availability, slots: newSlots });
    };

    const handleSlotGuestPriceChange = (index: number, guest: 'child' | 'infant', value: string) => {
        const newSlots = [...(availability.slots || [])];
        const slot = newSlots[index];
        const guestPrices = { ...slot.guestPrices };
        if (value === '') delete guestPrices[guest];
        else guestPrices[guest] = Number(value);
        newSlots[index] = {
            ...slot,
            guestPrices: Object.keys(guestPrices).length > 0 ? guestPrices : undefined,
        };
        setAvailability({ ...availability, slots: newSlots });
    };

    const addSlot = () => {
        const newSlots = [...(availability.slots || []), { time: '12:00', capacity: 10 }];
        setAvailability({ ...availability, slots: newSlots });
    };

    const removeSlot = (index: number) => {
        const newSlots = availability.slots?.filter((_, i: number) => i !== index) || [];
        setAvailability({ ...availability, slots: newSlots });
    };

    const handleDayToggle = (dayIndex: number) => {
        const currentDays = availability.availableDays || [];
        const newAvailableDays = [...currentDays];
        if (newAvailableDays.includes(dayIndex)) {
            setAvailability({ ...availability, availableDays: newAvailableDays.filter(d => d !== dayIndex) });
        } else {
            setAvailability({ ...availability, availableDays: [...newAvailableDays, dayIndex] });
        }
    };

    return (
        <div className="space-y-6">
            {/* Availability Type Selection */}
            <div className="space-y-3">
                <FormLabel icon={Clock}>Availability Type</FormLabel>
                <div className="relative">
                    <select 
                        value={availability?.type || 'daily'} 
                        onChange={handleTypeChange} 
                        className={`${inputBase} appearance-none cursor-pointer`}
                    >
                        <option value="daily">🔄 Daily (Repeats Weekly)</option>
                    </select>
                    <div className="absolute inset-y-0 right-0 flex items-center px-3 pointer-events-none">
                        <ChevronDown className="h-5 w-5 text-slate-400" />
                    </div>
                </div>
            </div>

            {/* Available Days Selection */}
            {availability?.type === 'daily' && (
                <div>
                    <FormLabel icon={Calendar}>Available Days</FormLabel>
                    <div className="flex flex-wrap gap-3">
                        {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((day, index) => (
                            <button 
                                key={day} 
                                type="button" 
                                onClick={() => handleDayToggle(index)} 
                                className={`px-6 py-3 text-sm font-semibold rounded-xl transition-all duration-200 transform hover:scale-105 active:scale-95 ${
                                    availability?.availableDays?.includes(index) 
                                        ? 'bg-gradient-to-r from-indigo-500 to-purple-600 text-white shadow-lg shadow-indigo-200' 
                                        : 'bg-white text-slate-600 border border-slate-200 hover:border-indigo-300 hover:text-indigo-600 shadow-sm'
                                }`}
                            >
                                {day}
                            </button>
                        ))}
                    </div>
                </div>
            )}

            {/* Time Slots Section */}
            <div className="space-y-6">
                <FormLabel icon={Users}>Time Slots & Capacity</FormLabel>
                
                <div className="space-y-4">
                    {(availability?.slots || []).map((slot: TimeSlot, index: number) => (
                        <div 
                            key={index} 
                            className="group grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-4 transition-all duration-200 hover:border-indigo-300 hover:shadow-md sm:grid-cols-2 xl:grid-cols-6"
                        >
                            {/* Time Input */}
                            <div>
                                <label className="block text-xs font-medium text-slate-500 mb-1">Time</label>
                                <div className="relative">
                                    <Clock className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                                    <input 
                                        type="time" 
                                        value={slot.time || ''} 
                                        onChange={(e) => handleSlotChange(index, 'time', e.target.value)} 
                                        className={`${inputBase} pl-10`}
                                    />
                                </div>
                            </div>

                            {/* Capacity Input */}
                            <div>
                                <label className="block text-xs font-medium text-slate-500 mb-1">Capacity</label>
                                <div className="relative">
                                    <Users className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                                    <input
                                        type="number"
                                        value={slot.capacity || 0}
                                        onChange={(e) => handleSlotChange(index, 'capacity', Number(e.target.value))}
                                        className={`${inputBase} pl-10`}
                                        placeholder="Max guests"
                                        min="1"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-medium text-slate-500 mb-1">Adult price (optional)</label>
                                <div className="relative">
                                    <CurrencyIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={slot.price ?? ''}
                                        onChange={(e) => handleSlotChange(
                                            index,
                                            'price',
                                            e.target.value === '' ? undefined : Number(e.target.value),
                                        )}
                                        className={`${inputBase} pl-10`}
                                        placeholder="Use adult base"
                                    />
                                </div>
                            </div>

                            {(['child', 'infant'] as const).map((guest) => (
                                <div key={guest}>
                                    <label className="mb-1 block text-xs font-medium capitalize text-slate-500">{guest} price (optional)</label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="0"
                                        value={slot.guestPrices?.[guest] ?? ''}
                                        onChange={(event) => handleSlotGuestPriceChange(index, guest, event.target.value)}
                                        className={inputBase}
                                        placeholder={`Use ${guest} base`}
                                    />
                                </div>
                            ))}

                            {/* Remove Button */}
                            <button 
                                type="button" 
                                onClick={() => removeSlot(index)} 
                                className="flex items-center justify-center w-10 h-10 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all duration-200 group-hover:opacity-100 opacity-70"
                            >
                                <XCircle className="h-4 w-4"/>
                            </button>
                        </div>
                    ))}
                </div>

                {/* Add Time Slot Button */}
                <button 
                    type="button" 
                    onClick={addSlot} 
                    className="w-full flex items-center justify-center gap-3 px-6 py-4 text-sm font-semibold text-indigo-600 bg-gradient-to-r from-indigo-50 to-purple-50 border-2 border-dashed border-indigo-300 rounded-xl hover:from-indigo-100 hover:to-purple-100 hover:border-indigo-400 transition-all duration-200 group"
                >
                    <Plus className="h-5 w-5 group-hover:scale-110 transition-transform duration-200"/> 
                    Add Time Slot
                </button>
            </div>
        </div>
    );
};

// --- Main Tour Form Component ---
export default function TourForm({ tourToEdit, onSave }: { tourToEdit?: Tour, onSave?: () => void }) {
    const router = useRouter();
    const { selectedCurrency } = useSettings();
    const CurrencyIcon = selectedCurrency.code === 'USD' ? DollarSign : Euro;
    
    const [isPanelOpen, setIsPanelOpen] = useState(false);
    const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);
    const [activeTab, setActiveTab] = useState('basic');

    // Add state for managing collapsible items
    const [expandedOptionIndex, setExpandedOptionIndex] = useState<number | null>(0);
    const [expandedItineraryIndex, setExpandedItineraryIndex] = useState<number | null>(0);
    const [expandedFaqIndex, setExpandedFaqIndex] = useState<number | null>(0);
    const [expandedAddOnGroupKey, setExpandedAddOnGroupKey] = useState<string | null>(null);

    // The urlType the tour was loaded with — keeps a legacy shape selectable
    // for that tour while new tours only ever offer Direct.
    const [savedUrlType, setSavedUrlType] = useState<string | null>(null);
    const [loadedForm, setLoadedForm] = useState<TourFormData | null>(null);
    // The translations as this form received them. Sent along with a save, so the
    // server can tell words staff typed from words that were only sent back.
    const loadedTranslations = useRef<Record<string, Record<string, unknown>>>({});
    const [formData, setFormData] = useState<TourFormData>({
        bookingCutoffMinutes: 0,
        title: '',
        slug: '',
        urlType: 'direct',
        breadcrumbLabel: '',
        parentPage: null,
        description: '',
        longDescription: '',
        duration: '',
        discountPrice: '',
        discountPercent: '',
        revenueGuestPrices: { child: '', infant: '' },
        destination: '',
        category: [],
        image: '',
        images: [],
        imageMetadata: [],
        highlights: [''],
        includes: [''],
        tags: '',
        isFeatured: false,
        whatsIncluded: [''],
        whatsNotIncluded: [''],
        whatToBring: [''],
        whatToWear: [''],
        physicalRequirements: '',
        accessibilityInfo: [''],
        meetingPoint: '',
        transportationDetails: '',
        mealInfo: '',
        weatherPolicy: '',
        photoPolicy: '',
        tipPolicy: '',
        healthSafety: [''],
        culturalInfo: [''],
        seasonalVariations: '',
        localCustoms: [''],
        notSuitableFor: [''],
        needToKnow: [''],
        itinerary: [],
        faqs: [],
        bookingOptions: [],
        addOns: [],
        isPublished: false,
        difficulty: '',
        maxGroupSize: 10,
        availability: {
            type: 'daily',
            availableDays: [0, 1, 2, 3, 4, 5, 6],
            slots: [{ time: '10:00', capacity: 10 }]
        },
        attractions: [],
        interests: [],
        translations: {},
    });

    const [destinations, setDestinations] = useState<Destination[]>([]);
    const [categories, setCategories] = useState<Category[]>([]);
    const [attractions, setAttractions] = useState<AttractionInterest[]>([]);
    const [interests, setInterests] = useState<AttractionInterest[]>([]);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [isUploading, setIsUploading] = useState(false);

    useEffect(() => {
        if (tourToEdit) {
            queueMicrotask(() => {
            setIsSlugManuallyEdited(Boolean(tourToEdit.slug));
            setSavedUrlType((tourToEdit.urlType as UrlType) || 'default');
            
            const initialData: Partial<TourFormData> = {
                bookingCutoffMinutes: tourToEdit.bookingCutoffMinutes ?? 0,
                title: tourToEdit.title || '',
                slug: tourToEdit.slug || '',
                urlType: (tourToEdit.urlType as UrlType) || 'default',
                breadcrumbLabel: tourToEdit.breadcrumbLabel || '',
                parentPage: tourToEdit.parentPage || null,
                description: tourToEdit.description || '',
                longDescription: tourToEdit.longDescription || '',
                duration: tourToEdit.duration || '',
                discountPrice: tourToEdit.discountPrice || tourToEdit.price || '',
                discountPercent: tourToEdit.discountPercent ?? '',
                revenueGuestPrices: tourToEdit.revenueGuestPrices
                    ? {
                        adult: tourToEdit.discountPrice || tourToEdit.price || '',
                        child: tourToEdit.revenueGuestPrices.child ?? '',
                        infant: tourToEdit.revenueGuestPrices.infant ?? '',
                    }
                    : { child: '', infant: '' },
                destination: getReferenceId(tourToEdit.destination),
                category: Array.isArray(tourToEdit.category)
                    ? tourToEdit.category.map(getReferenceId).filter(Boolean)
                    : (getReferenceId(tourToEdit.category) ? [getReferenceId(tourToEdit.category)] : []),
                image: tourToEdit.image || '', 
                images: tourToEdit.images || [],
                imageMetadata: ensureImageMetadata(
                    tourToEdit.imageMetadata,
                    [tourToEdit.image || '', ...(tourToEdit.images || [])],
                ),
                highlights: (tourToEdit.highlights?.length ?? 0) > 0 ? tourToEdit.highlights! : [''],
                includes: (tourToEdit.includes?.length ?? 0) > 0 ? tourToEdit.includes! : [''],
                tags: Array.isArray(tourToEdit.tags) ? tourToEdit.tags.join(', ') : (tourToEdit.tags || ''),
                isFeatured: tourToEdit.isFeatured || false,
                whatsIncluded: (tourToEdit.whatsIncluded?.length ?? 0) > 0 ? tourToEdit.whatsIncluded! : [''],
                whatsNotIncluded: (tourToEdit.whatsNotIncluded?.length ?? 0) > 0 ? tourToEdit.whatsNotIncluded! : [''],
                whatToBring: (tourToEdit.whatToBring?.length ?? 0) > 0 ? tourToEdit.whatToBring! : [''],
                whatToWear: (tourToEdit.whatToWear?.length ?? 0) > 0 ? tourToEdit.whatToWear! : [''],
                physicalRequirements: tourToEdit.physicalRequirements || '',
                accessibilityInfo: (tourToEdit.accessibilityInfo?.length ?? 0) > 0 ? tourToEdit.accessibilityInfo! : [''],
                meetingPoint: tourToEdit.meetingPoint || '',
                transportationDetails: tourToEdit.transportationDetails || '',
                mealInfo: tourToEdit.mealInfo || '',
                weatherPolicy: tourToEdit.weatherPolicy || '',
                photoPolicy: tourToEdit.photoPolicy || '',
                tipPolicy: tourToEdit.tipPolicy || '',
                healthSafety: (tourToEdit.healthSafety?.length ?? 0) > 0 ? tourToEdit.healthSafety! : [''],
                culturalInfo: (tourToEdit.culturalInfo?.length ?? 0) > 0 ? tourToEdit.culturalInfo! : [''],
                seasonalVariations: tourToEdit.seasonalVariations || '',
                localCustoms: (tourToEdit.localCustoms?.length ?? 0) > 0 ? tourToEdit.localCustoms! : [''],
                notSuitableFor: (tourToEdit.notSuitableFor?.length ?? 0) > 0 ? tourToEdit.notSuitableFor! : [''],
                needToKnow: (tourToEdit.needToKnow?.length ?? 0) > 0 ? tourToEdit.needToKnow! : [''],
                itinerary: (tourToEdit.itinerary?.length ?? 0) > 0 ? tourToEdit.itinerary! : [{ day: 1, title: '', description: '' }],
                faqs: ((tourToEdit.faq || tourToEdit.faqs)?.length ?? 0) > 0 ? (tourToEdit.faq || tourToEdit.faqs)! : [{ question: '', answer: '' }],
                bookingOptions: (tourToEdit.bookingOptions?.length ?? 0) > 0
                    ? tourToEdit.bookingOptions!.map((option: BookingOption, optionIndex: number) => ({
                        pricingKey: option.pricingKey,
                        clientKey: option.pricingKey || `existing-option-${optionIndex + 1}`,
                        type: option.type || 'Per Person',
                        label: option.label || '',
                        price: option.price || 0,
                        guestPrices: option.guestPrices
                            ? { adult: option.price || 0, child: option.guestPrices.child ?? '', infant: option.guestPrices.infant ?? '' }
                            : { child: '', infant: '' },
                        description: option.description || '',
                        originalPrice: option.originalPrice || undefined,
                        // Capacities MUST round-trip: this mapping is a
                        // whitelist, so a field missing here is silently
                        // erased the next time the tour is saved.
                        minCapacity: option.minCapacity ?? '',
                        maxCapacity: option.maxCapacity ?? '',
                        duration: option.duration || '',
                        languages: option.languages || [],
                        highlights: option.highlights || [],
                        groupSize: option.groupSize || '',
                        difficulty: option.difficulty || '',
                        badge: option.badge || '',
                        discount: option.discount || 0,
                        applyTourDiscount: option.applyTourDiscount || false,
                        timeSlots: Array.isArray(option.timeSlots) && option.timeSlots.length > 0
                            ? option.timeSlots
                            : (tourToEdit.availability?.slots || ([{ time: '10:00', capacity: 10 }] as TimeSlot[])).map((slot) => ({
                                time: slot.time,
                                capacity: slot.capacity,
                                price: slot.price,
                                guestPrices: slot.guestPrices,
                            })),
                        isRecommended: option.isRecommended || false
                    }))
                    : [{
                        clientKey: 'draft-option-1',
                        type: 'Per Person',
                        label: '',
                        price: 0,
                        guestPrices: { child: '', infant: '' },
                        description: '',
                        originalPrice: undefined,
                        duration: '',
                        languages: [],
                        highlights: [],
                        groupSize: '',
                        difficulty: '',
                        badge: '',
                        discount: 0,
                        applyTourDiscount: false,
                        timeSlots: (tourToEdit.availability?.slots || ([{ time: '10:00', capacity: 10 }] as TimeSlot[])).map((slot) => ({
                            time: slot.time,
                            capacity: slot.capacity,
                            price: slot.price,
                            guestPrices: slot.guestPrices,
                        })),
                        isRecommended: false
                    }],
                addOns: (tourToEdit.addOns?.length ?? 0) > 0
                    ? tourToEdit.addOns!.map((addon) => ({
                        ...addon,
                        groupKey: addon.groupKey || 'legacy-add-ons',
                        groupTitle: addon.groupTitle || '',
                        bookingOptionKeys: Array.isArray(addon.bookingOptionKeys) ? addon.bookingOptionKeys : [],
                        // Legacy add-ons derived per-person pricing from the Food category.
                        pricingMethod: addon.pricingMethod || (addon.category === 'Food' ? 'per_person' : 'per_unit'),
                    }))
                    : [],
             isPublished: tourToEdit.isPublished || false,
                difficulty: tourToEdit.difficulty || '',
                maxGroupSize: tourToEdit.maxGroupSize || 10,
                metaTitle: tourToEdit.metaTitle || '',
                metaDescription: tourToEdit.metaDescription || '',
                keywords: Array.isArray(tourToEdit.keywords) ? tourToEdit.keywords.join(', ') : (tourToEdit.keywords || ''),
                translations: normalizeTranslations(tourToEdit.translations),
            };
            
            if (tourToEdit.availability && tourToEdit.availability.slots) {
                initialData.availability = {
                    type: tourToEdit.availability.type || 'daily',
                    availableDays: tourToEdit.availability.availableDays || [0, 1, 2, 3, 4, 5, 6],
                    slots: tourToEdit.availability.slots?.length > 0 ? tourToEdit.availability.slots : [{ time: '10:00', capacity: 10 }]
                };
            } else {
                initialData.availability = {
                    type: 'daily',
                    availableDays: [0, 1, 2, 3, 4, 5, 6],
                    slots: [{ time: '10:00', capacity: 10 }]
                };
            }

            // Handle attractions and interests - extract IDs if they're populated objects
            const attractionIds = Array.isArray(tourToEdit.attractions)
                ? tourToEdit.attractions.map(getReferenceId).filter(Boolean)
                : [];
            const interestIds = Array.isArray(tourToEdit.interests)
                ? tourToEdit.interests.map(getReferenceId).filter(Boolean)
                : [];

            initialData.attractions = attractionIds;
            initialData.interests = interestIds;

            setLoadedForm(initialData as TourFormData);
            loadedTranslations.current = initialData.translations ?? {};
            setFormData(initialData as TourFormData);
            
            // On edit, expand the first item in each collapsible section if they exist
            if ((initialData.bookingOptions?.length ?? 0) > 0) setExpandedOptionIndex(0);
            if ((initialData.itinerary?.length ?? 0) > 0) setExpandedItineraryIndex(0);
            if ((initialData.faqs?.length ?? 0) > 0) setExpandedFaqIndex(0);
            });
        }
    }, [tourToEdit]);

    // On its own: trying the lists again must not put the form back to what was stored.
    const [listsFailed, setListsFailed] = useState(false);
    const [listsTry, setListsTry] = useState(0);
    useEffect(() => {
        const fetchData = async () => {
            try {
                const [destRes, catRes, attractionsRes] = await Promise.all([
                    fetch('/api/admin/tours/destinations'),
                    // includeEmpty: a newly created category has no tours yet and
                    // would otherwise be missing from this picker.
                    fetch('/api/categories?includeEmpty=true'),
                    fetch('/api/attractions-interests')
                ]);

                if (!destRes.ok) throw new Error(`Failed to fetch destinations: ${destRes.statusText}`);
                if (!catRes.ok) throw new Error(`Failed to fetch categories: ${catRes.statusText}`);

                if (!attractionsRes.ok) throw new Error(`Failed to fetch attractions: ${attractionsRes.statusText}`);

                const destData = await destRes.json();
                const catData = await catRes.json();
                const attractionsData = await attractionsRes.json();

                setListsFailed(false);
                if (destData?.success) {
                    const destinationOptions: Destination[] = destData.data || [];
                    setDestinations(destinationOptions);
                    setFormData((prev) => {
                        if (!prev.destination) return prev;

                        const canonicalDestination = destinationOptions.find((destination) =>
                            destination._id === prev.destination ||
                            destination.duplicateIds?.includes(prev.destination)
                        );

                        if (!canonicalDestination || canonicalDestination._id === prev.destination) {
                            return prev;
                        }

                        return { ...prev, destination: canonicalDestination._id };
                    });
                }
                if (catData?.success) setCategories(catData.data);
                if (attractionsData?.success) {
                    setAttractions(attractionsData.data.attractions || []);
                    setInterests(attractionsData.data.interests || []);
                }
            } catch (err) {
                console.error('Error fetching data:', err);
                setListsFailed(true);
            }
        };
        fetchData();
    }, [tourToEdit, listsTry]);

    const resetForm = () => {
        setSavedUrlType(null);
        setLoadedForm(null);
        loadedTranslations.current = {};
        setFormData({
            bookingCutoffMinutes: 0,
            title: '',
            slug: '',
            urlType: 'direct',
            breadcrumbLabel: '',
            parentPage: null,
            description: '',
            longDescription: '',
            duration: '',
            discountPrice: '',
            discountPercent: '',
            revenueGuestPrices: { child: '', infant: '' },
            destination: '',
            category: [],
            image: '',
            images: [],
            imageMetadata: [],
            highlights: [''],
            includes: [''],
            tags: '',
            isFeatured: false,
            whatsIncluded: [''],
            whatsNotIncluded: [''],
            whatToBring: [''],
            whatToWear: [''],
            physicalRequirements: '',
            accessibilityInfo: [''],
            meetingPoint: '',
            transportationDetails: '',
            mealInfo: '',
            weatherPolicy: '',
            photoPolicy: '',
            tipPolicy: '',
            healthSafety: [''],
            culturalInfo: [''],
            seasonalVariations: '',
            localCustoms: [''],
            notSuitableFor: [''],
            needToKnow: [''],
            itinerary: [{ day: 1, title: '', description: '' }],
            faqs: [{ question: '', answer: '' }],
            bookingOptions: [{
                clientKey: 'draft-option-1',
                type: 'Per Person',
                label: '',
                price: 0,
                minCapacity: 1,
                guestPrices: { child: '', infant: '' },
                timeSlots: [{ time: '10:00', capacity: 10 }],
            }],
           addOns: [],
        isPublished: false,
        difficulty: '',
        maxGroupSize: 10,
        availability: {
            type: 'daily',
            availableDays: [0, 1, 2, 3, 4, 5, 6],
            slots: [{ time: '10:00', capacity: 10 }]
        },
        attractions: [],
        interests: [],
        metaTitle: '',
        metaDescription: '',
        keywords: '',
        translations: {},
    });
    };

    const openPanelForCreate = () => {
        resetForm();
        setActiveTab('basic');
        setIsPanelOpen(true);
    };

    const openPanelForEdit = () => {
        setActiveTab('basic');
        setIsPanelOpen(true);
    };

    const setAvailability = (availabilityData: Availability) => {
        setFormData((prev) => ({
            ...prev,
            availability: availabilityData,
            // Removing or renaming a universal slot must also remove it from
            // every option. Otherwise the hidden stale slot remains bookable.
            bookingOptions: pruneBookingOptionTimeSlots(
                prev.bookingOptions,
                availabilityData.slots,
            ),
        }));
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => {
        const target = e.target as HTMLInputElement;
        const { name, value, type } = target;

        if (type === 'checkbox') {
            setFormData((p) => ({ ...p, [name]: (target as HTMLInputElement).checked }));
            return;
        }

        setFormData((p) => ({ ...p, [name]: value }));

        if (name === 'title' && !isSlugManuallyEdited) {
            const newSlug = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
            setFormData((p) => ({ ...p, slug: newSlug }));
        }

        if (name === 'slug') {
            setIsSlugManuallyEdited(true);
        }
    };

    const handleMultiSelectChange = (fieldName: 'attractions' | 'interests' | 'category', selectedId: string) => {
        setFormData((prev) => {
            const currentValues = prev[fieldName] || [];
            const isSelected = currentValues.includes(selectedId);

            if (isSelected) {
                // Remove if already selected
                return { ...prev, [fieldName]: currentValues.filter(id => id !== selectedId) };
            } else {
                // Add if not selected
                return { ...prev, [fieldName]: [...currentValues, selectedId] };
            }
        });
    };

    const handleTextAreaArrayChange = (fieldName: string, e: React.ChangeEvent<HTMLTextAreaElement>) => {
        const value = e.target.value;
        const arrayValue = value.split('\n');
        setFormData((p) => ({ ...p, [fieldName]: arrayValue }));
    };

    const toggleItineraryItem = (index: number) => {
        setExpandedItineraryIndex(expandedItineraryIndex === index ? null : index);
    };

   // Make sure the itinerary icon handling is correct in the form
const handleItineraryChange = (index: number, field: string, value: string | number) => {
  const updatedItinerary = [...formData.itinerary];
  updatedItinerary[index] = { ...updatedItinerary[index], [field]: value };
  setFormData((p) => ({ ...p, itinerary: updatedItinerary }));
};

const handleItineraryCoordinateChange = (index: number, field: 'lat' | 'lng', value: string) => {
  const updatedItinerary = [...formData.itinerary];
  const current = updatedItinerary[index];
  if (!current) return;
  updatedItinerary[index] = {
    ...current,
    coordinates: { ...current.coordinates, [field]: value },
  };
  setFormData((p) => ({ ...p, itinerary: updatedItinerary }));
};

// The storefront renders one "Includes" chip per entry, so the textarea is
// stored as a list rather than a blob.
const handleItineraryIncludesChange = (index: number, value: string) => {
  const updatedItinerary = [...formData.itinerary];
  updatedItinerary[index] = {
    ...updatedItinerary[index],
    includes: value.split('\n').map((line) => line.trim()).filter(Boolean),
  };
  setFormData((p) => ({ ...p, itinerary: updatedItinerary }));
};

// Ensure icon is properly saved when adding new items
const addItineraryItem = () => {
  const newDay = formData.itinerary.length + 1;
  setFormData((p) => ({ 
    ...p, 
    itinerary: [...p.itinerary, { 
      day: newDay, 
      title: '', 
      description: '', 
      icon: 'location' // Default icon
    }] 
  }));
  setExpandedItineraryIndex(formData.itinerary.length);
};

    /**
     * Move a step up or down. `day` is renumbered for the whole list so the
     * stored order and the displayed numbers can never disagree, and the
     * moved step stays expanded so the editor keeps their place.
     */
    const moveItineraryItem = (index: number, direction: -1 | 1) => {
        const target = index + direction;
        if (target < 0 || target >= formData.itinerary.length) return;
        const reordered = [...formData.itinerary];
        [reordered[index], reordered[target]] = [reordered[target], reordered[index]];
        reordered.forEach((item, i: number) => { item.day = i + 1; });
        setFormData((p) => ({ ...p, itinerary: reordered }));
        setExpandedItineraryIndex((current) => (current === index ? target : current === target ? index : current));
    };

    const removeItineraryItem = (index: number) => {
        if (formData.itinerary.length <= 1) return;
        const updatedItinerary = formData.itinerary.filter((_, i: number) => i !== index);
        updatedItinerary.forEach((item, i: number) => {
            item.day = i + 1;
        });
        setFormData((p) => ({ ...p, itinerary: updatedItinerary }));
        setExpandedItineraryIndex(null);
    };

    const toggleFaqItem = (index: number) => {
        setExpandedFaqIndex(expandedFaqIndex === index ? null : index);
    };

    const handleFAQChange = (index: number, field: string, value: string) => {
        const updatedFAQs = [...formData.faqs];
        updatedFAQs[index] = { ...updatedFAQs[index], [field]: value };
        setFormData((p) => ({ ...p, faqs: updatedFAQs }));
    };

    const addFAQ = () => {
        setFormData((p) => ({
            ...p,
            faqs: [...p.faqs, { question: '', answer: '' }]
        }));
        setExpandedFaqIndex(formData.faqs.length);
    };

    const removeFAQ = (index: number) => {
        if (formData.faqs.length <= 1) return;
        const updatedFAQs = formData.faqs.filter((_, i: number) => i !== index);
        setFormData((p) => ({ ...p, faqs: updatedFAQs }));
        setExpandedFaqIndex(null);
    };

    const toggleBookingOption = (index: number) => {
        setExpandedOptionIndex(expandedOptionIndex === index ? null : index);
    };

    const handleBookingOptionChange = (index: number, field: string, value: string | number | boolean | string[] | GuestPriceInput) => {
        const updatedOptions = [...formData.bookingOptions];
        updatedOptions[index] = { ...updatedOptions[index], [field]: value };
        if (field === 'type') {
            // Capacity defaults follow the pricing type (client decision):
            // Per Person 1, Per Couple 2, Per Family 4 (editable); Per Group
            // starts empty and must be authored before the tour can save.
            const fallback = defaultMinCapacity(String(value));
            updatedOptions[index] = {
                ...updatedOptions[index],
                minCapacity: fallback === null ? '' : fallback,
            };
        }
        setFormData((p) => ({ ...p, bookingOptions: updatedOptions }));
    };

    // Shared capacity validation for whole-form save and individual option
    // save; mirrors the server's bookingOptionCapacityError.
    const bookingOptionCapacityIssue = (options: typeof formData.bookingOptions): string | null => {
        for (const [index, option] of options.entries()) {
            const name = option.label?.trim() || `Booking option ${index + 1}`;
            const minText = String(option.minCapacity ?? '').trim();
            const maxText = String(option.maxCapacity ?? '').trim();
            const min = minText === '' ? undefined : Number(minText);
            const max = maxText === '' ? undefined : Number(maxText);
            if (min !== undefined && (!Number.isInteger(min) || min < 1 || min > 100)) {
                return `${name}: minimum capacity must be a whole number between 1 and 100.`;
            }
            if (max !== undefined && (!Number.isInteger(max) || max < 1 || max > 1000)) {
                return `${name}: maximum capacity must be a whole number between 1 and 1000.`;
            }
            if (min !== undefined && max !== undefined && max < min) {
                return `${name}: maximum capacity cannot be below the minimum capacity.`;
            }
            // Couple/Family inherit their type default when blank (matching
            // the server); only Per Group has no default and must be authored.
            if (min === undefined && minCapacityRequired(option.type) && defaultMinCapacity(option.type) === null) {
                return `${name}: enter a minimum capacity — a ${option.type} option cannot be saved without one.`;
            }
            const slotPriceIssue = unitSlotPriceIssue({
                type: option.type,
                minCapacity: min,
                price: option.price,
                timeSlots: option.timeSlots,
            }, name);
            if (slotPriceIssue) return slotPriceIssue;
        }
        return null;
    };

    const handleBookingOptionSlotToggle = (optionIndex: number, slot: TimeSlot) => {
        const updatedOptions = [...formData.bookingOptions];
        const option = updatedOptions[optionIndex];
        const currentSlots = Array.isArray(option.timeSlots) ? option.timeSlots : [];
        const isSelected = currentSlots.some((entry) => entry.time === slot.time);
        const nextSlots = isSelected
            ? currentSlots.filter((entry) => entry.time !== slot.time)
            : [...currentSlots, { time: slot.time, capacity: slot.capacity, price: slot.price, guestPrices: slot.guestPrices }];
        updatedOptions[optionIndex] = { ...option, timeSlots: nextSlots };
        setFormData((previous) => ({ ...previous, bookingOptions: updatedOptions }));
    };

    const handleBookingOptionSlotPrice = (optionIndex: number, time: string, value: string) => {
        const updatedOptions = [...formData.bookingOptions];
        const option = updatedOptions[optionIndex];
        updatedOptions[optionIndex] = {
            ...option,
            timeSlots: (option.timeSlots || []).map((slot) => (
                slot.time === time
                    ? { ...slot, price: value === '' ? undefined : Number(value) }
                    : slot
            )),
        };
        setFormData((previous) => ({ ...previous, bookingOptions: updatedOptions }));
    };

    const handleBookingOptionSlotGuestPrice = (optionIndex: number, time: string, guest: 'child' | 'infant', value: string) => {
        const updatedOptions = [...formData.bookingOptions];
        const option = updatedOptions[optionIndex];
        updatedOptions[optionIndex] = {
            ...option,
            timeSlots: (option.timeSlots || []).map((slot) => {
                if (slot.time !== time) return slot;
                const guestPrices = { ...slot.guestPrices };
                if (value === '') delete guestPrices[guest];
                else guestPrices[guest] = Number(value);
                return { ...slot, guestPrices: Object.keys(guestPrices).length > 0 ? guestPrices : undefined };
            }),
        };
        setFormData((previous) => ({ ...previous, bookingOptions: updatedOptions }));
    };

    const addBookingOption = () => {
        const clientKey = `draft-option-${Date.now()}-${formData.bookingOptions.length + 1}`;
        setFormData((p) => ({
            ...p,
            bookingOptions: [...p.bookingOptions, {
                clientKey,
                type: 'Per Person',
                label: '',
                price: 0,
                minCapacity: 1,
                guestPrices: { child: '', infant: '' },
                timeSlots: (p.availability?.slots || []).map((slot) => ({
                    time: slot.time,
                    capacity: slot.capacity,
                    price: slot.price,
                    guestPrices: slot.guestPrices,
                })),
            }]
        }));
        setExpandedOptionIndex(formData.bookingOptions.length);
    };

    const removeBookingOption = (index: number) => {
        if (formData.bookingOptions.length <= 1) return;
        const updatedOptions = formData.bookingOptions.filter((_, i: number) => i !== index);
        setFormData((p) => ({ ...p, bookingOptions: updatedOptions }));
        setExpandedOptionIndex(null);
    };

    // A save that leaves options without a price still succeeds ("Price on
    // request" options are kept on purpose); staff are told which ones.
    const showUnpricedOptionsNotice = (names: unknown) => {
        if (!Array.isArray(names)) return;
        const message = unpricedOptionsMessage(names.filter((name): name is string => typeof name === 'string'));
        if (message) toast(message, { duration: 10000, id: 'unpriced-options-notice' });
    };

    const saveIndividualBookingOption = async (index: number) => {
        if (!tourToEdit?._id) {
            toast.error('Please save the tour first before updating individual options');
            return;
        }

        const option = pruneBookingOptionTimeSlots(
            [formData.bookingOptions[index]],
            formData.availability?.slots,
        )[0];
        if (!option.label?.trim()) {
            toast.error('Option name is required');
            return;
        }
        if (hasPartialGuestPrices(option.guestPrices)) {
            toast.error('Enter both child and infant prices, or leave both blank');
            return;
        }
        const optionCapacityIssue = bookingOptionCapacityIssue([option]);
        if (optionCapacityIssue) {
            toast.error(optionCapacityIssue);
            return;
        }

        try {
            const response = await fetch(`/api/tours/${tourToEdit._id}/booking-options`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ 
                    index, 
                    option: {
                        ...option,
                        price: parseFloat(String(option.price)) || 0,
                        originalPrice: option.originalPrice ? parseFloat(String(option.originalPrice)) : undefined,
                        guestPrices: normalizeGuestPrices(option.price, option.guestPrices),
                    }
                }),
            });

            if (response.ok) {
                toast.success('Booking option saved successfully!');
                const saved = await response.json().catch(() => null);
                showUnpricedOptionsNotice(saved?.warnings?.unpricedOptions);
            } else {
                const errorData = await response.json();
                toast.error(`Failed to save option: ${errorData.error || 'Unknown error'}`);
            }
        } catch (error) {
            console.error('Save option error:', error);
            toast.error('Failed to save booking option');
        }
    };

    const handleAddOnChange = (index: number, field: string, value: string | number | string[]) => {
        const updatedAddOns = [...formData.addOns];
        updatedAddOns[index] = { ...updatedAddOns[index], [field]: value };
        setFormData((p) => ({ ...p, addOns: updatedAddOns }));
    };

    const addAddOn = (groupKey?: string) => {
        const resolvedGroupKey = groupKey || `addon-group-${Date.now()}`;
        const existingGroup = formData.addOns.find((addOn) => addOn.groupKey === resolvedGroupKey);
        setFormData((p) => ({
            ...p,
            addOns: [...p.addOns, {
                name: '',
                description: '',
                price: 0,
                pricingMethod: 'per_unit' as const,
                groupKey: resolvedGroupKey,
                groupTitle: existingGroup?.groupTitle || '',
                bookingOptionKeys: existingGroup?.bookingOptionKeys || [],
            }]
        }));
        setExpandedAddOnGroupKey(resolvedGroupKey);
    };

    const removeAddOn = (index: number) => {
        const updatedAddOns = formData.addOns.filter((_, i: number) => i !== index);
        setFormData((p) => ({ ...p, addOns: updatedAddOns }));
    };

    const addOnGroups = useMemo(() => {
        const groups = new globalThis.Map<string, { key: string; title: string; bookingOptionKeys: string[]; entries: Array<{ addOn: AddOn; index: number }> }>();
        formData.addOns.forEach((addOn, index) => {
            const key = addOn.groupKey || 'legacy-add-ons';
            const group = groups.get(key) || { key, title: addOn.groupTitle || '', bookingOptionKeys: addOn.bookingOptionKeys || [], entries: [] };
            group.entries.push({ addOn, index });
            groups.set(key, group);
        });
        return Array.from(groups.values());
    }, [formData.addOns]);

    const updateAddOnGroup = (groupKey: string, changes: Pick<AddOn, 'groupTitle' | 'bookingOptionKeys'>) => {
        setFormData((previous) => ({
            ...previous,
            addOns: previous.addOns.map((addOn) => addOn.groupKey === groupKey ? { ...addOn, ...changes } : addOn),
        }));
    };

    const removeAddOnGroup = (groupKey: string) => {
        setFormData((previous) => ({
            ...previous,
            addOns: previous.addOns.filter((addOn) => addOn.groupKey !== groupKey),
        }));
        setExpandedAddOnGroupKey(null);
    };

    const handleListChange = (index: number, value: string, field: 'highlights' | 'includes') => {
        const updated = [...formData[field]];
        updated[index] = value;
        setFormData((p) => ({ ...p, [field]: updated }));
    };

    const addListItem = (field: 'highlights' | 'includes') => {
        setFormData((p) => ({ ...p, [field]: [...p[field], ''] }));
    };

    const removeListItem = (index: number, field: 'highlights' | 'includes') => {
        if (formData[field].length <= 1) return;
        setFormData((p) => ({ ...p, [field]: p[field].filter((_, i: number) => i !== index) }));
    };

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, isMainImage = true) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;

        setIsUploading(true);
        const promise = uploadImageFiles(isMainImage ? files.slice(0, 1) : files)
            .then((urls) => {
                setFormData((prevData) => {
                    const image = isMainImage ? urls[0] : prevData.image;
                    const images = isMainImage ? prevData.images : [...prevData.images, ...urls];
                    return {
                        ...prevData,
                        image,
                        images,
                        imageMetadata: ensureImageMetadata(prevData.imageMetadata, [image, ...images]),
                    };
                });
                return `${urls.length} image${urls.length === 1 ? '' : 's'} uploaded successfully!`;
            });

        toast.promise(promise, {
            loading: 'Uploading image...',
            success: (message) => message as string,
            error: (err) => err.message || 'Upload failed. Please try again.',
        }).finally(() => {
            setIsUploading(false);
        });
    };

    const removeGalleryImage = (imageUrl: string) => {
        setFormData((p) => ({
            ...p,
            images: p.images.filter((u: string) => u !== imageUrl),
            imageMetadata: p.imageMetadata.filter((item) => item.url !== imageUrl),
        }));
    };

    const updateImageMetadata = (value: ImageMetadata) => {
        setFormData((prev) => ({
            ...prev,
            imageMetadata: [
                ...prev.imageMetadata.filter((item) => item.url !== value.url),
                value,
            ],
        }));
    };

    const pendingCutoffPayload = cutoffAwareTourPayload({ ...formData }, { ...formData }, tourToEdit && loadedForm ? { ...loadedForm } : null);
    const isCutoffOnlyChange = Boolean(tourToEdit && isValidBookingCutoff(formData.bookingCutoffMinutes) && Object.keys(pendingCutoffPayload).length === 1 && 'bookingCutoffMinutes' in pendingCutoffPayload);

   const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setIsSubmitting(true);

        if (!isValidBookingCutoff(formData.bookingCutoffMinutes)) {
            toast.error('Enter a valid booking cutoff, up to 30 days.');
            setActiveTab('settings');
            setIsSubmitting(false);
            return;
        }
        const narrowPayload = cutoffAwareTourPayload({ ...formData }, { ...formData }, tourToEdit && loadedForm ? { ...loadedForm } : null);
        if (tourToEdit && Object.keys(narrowPayload).length === 1 && 'bookingCutoffMinutes' in narrowPayload) {
            try {
                const response = await fetch(`/api/admin/tours/${tourToEdit._id}`, {
                    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(narrowPayload),
                });
                const data = await response.json();
                if (!response.ok) throw new Error(data.error || 'Could not save the booking cutoff.');
                toast.success('Booking cutoff updated.');
                setLoadedForm({ ...formData });
                if (onSave) onSave();
                router.refresh();
            } catch (error) {
                toast.error(error instanceof Error ? error.message : 'Could not save the booking cutoff.');
            } finally { setIsSubmitting(false); }
            return;
        }
        // Enhanced validation
        if (
            !formData.title?.trim() ||
            !formData.description?.trim() ||
            !formData.duration?.trim() ||
            !formData.discountPrice ||
            !formData.destination ||
            !formData.category?.length
        ) {
            toast.error('Please fill all required fields: Title, Description, Duration, Discount Price, Destination, and at least one Category.');
            setIsSubmitting(false);
            return;
        }
        // A removed main image must be replaced before saving; there is no
        // fallback picture to save in its place.
        if (isMissingMainImage(formData.image)) {
            toast.error(MAIN_IMAGE_REQUIRED_MESSAGE);
            setActiveTab('media');
            setIsSubmitting(false);
            return;
        }
        if (hasPartialGuestPrices(formData.revenueGuestPrices) || formData.bookingOptions.some((option) => hasPartialGuestPrices(option.guestPrices))) {
            toast.error('Each price set must include both child and infant prices, or leave both blank.');
            setIsSubmitting(false);
            return;
        }
        const capacityIssue = bookingOptionCapacityIssue(formData.bookingOptions);
        if (capacityIssue) {
            toast.error(capacityIssue);
            setActiveTab('booking');
            setIsSubmitting(false);
            return;
        }
        const invalidCoordinateIndex = formData.itinerary.findIndex((item) => {
            const latText = String(item.coordinates?.lat ?? '').trim();
            const lngText = String(item.coordinates?.lng ?? '').trim();
            if (!latText && !lngText) return false;
            const lat = Number(latText);
            const lng = Number(lngText);
            return !latText || !lngText || !Number.isFinite(lat) || !Number.isFinite(lng)
                || lat < -90 || lat > 90 || lng < -180 || lng > 180;
        });
        if (invalidCoordinateIndex >= 0) {
            toast.error(`Step ${invalidCoordinateIndex + 1} needs a valid latitude and longitude, or both fields must be empty.`);
            setActiveTab('itinerary');
            setExpandedItineraryIndex(invalidCoordinateIndex);
            setIsSubmitting(false);
            return;
        }

        try {
            const { translations, ...cleanedData } = formData;
            const hasTranslations = Object.keys(translations).length > 0;
            const syncedBookingOptions = pruneBookingOptionTimeSlots(
                cleanedData.bookingOptions,
                cleanedData.availability?.slots,
            );

            const payload = {
                bookingCutoffMinutes: cleanedData.bookingCutoffMinutes,
                title: cleanedData.title.trim(),
                slug: cleanedData.slug.trim(),
                urlType: cleanedData.urlType || 'default',
                breadcrumbLabel: cleanedData.breadcrumbLabel.trim(),
                parentPage: cleanedData.parentPage,
                description: cleanedData.description.trim(),
                duration: cleanedData.duration.trim(),
                price: parseFloat(String(cleanedData.discountPrice)) || 0,
                discountPrice: parseFloat(String(cleanedData.discountPrice)) || 0,
                // Blank means "no percentage discount", not zero-priced. Sent as
                // null (not undefined) so clearing the field survives JSON and
                // actually unsets the stored percent on update.
                discountPercent: String(cleanedData.discountPercent ?? '').trim() === ''
                    ? null
                    : Math.max(0, Math.min(100, parseFloat(String(cleanedData.discountPercent)) || 0)),
                revenueGuestPrices: normalizeGuestPrices(cleanedData.discountPrice, cleanedData.revenueGuestPrices),
                longDescription: cleanedData.longDescription?.trim() || cleanedData.description.trim(),
                destination: cleanedData.destination,
                category: cleanedData.category,
                difficulty: cleanedData.difficulty || 'Easy',
                maxGroupSize: parseInt(String(cleanedData.maxGroupSize)) || 10,
                isPublished: Boolean(cleanedData.isPublished),
                isFeatured: Boolean(cleanedData.isFeatured),
                image: cleanedData.image,
                images: Array.isArray(cleanedData.images) ? cleanedData.images : [],
                imageMetadata: ensureImageMetadata(
                    cleanedData.imageMetadata,
                    [cleanedData.image, ...(cleanedData.images || [])].filter(Boolean),
                ),
                highlights: Array.isArray(cleanedData.highlights) ? cleanedData.highlights.filter((item: string) => item.trim() !== '') : [],
                includes: Array.isArray(cleanedData.includes) ? cleanedData.includes.filter((item: string) => item.trim() !== '') : [],
                whatsIncluded: Array.isArray(cleanedData.whatsIncluded) ? cleanedData.whatsIncluded.filter((item: string) => item.trim() !== '') : [],
                whatsNotIncluded: Array.isArray(cleanedData.whatsNotIncluded) ? cleanedData.whatsNotIncluded.filter((item: string) => item.trim() !== '') : [],
                whatToBring: cleanedData.whatToBring.filter((item) => item.trim()),
                whatToWear: cleanedData.whatToWear.filter((item) => item.trim()),
                physicalRequirements: cleanedData.physicalRequirements.trim(),
                accessibilityInfo: cleanedData.accessibilityInfo.filter((item) => item.trim()),
                meetingPoint: cleanedData.meetingPoint.trim(),
                transportationDetails: cleanedData.transportationDetails.trim(),
                mealInfo: cleanedData.mealInfo.trim(),
                weatherPolicy: cleanedData.weatherPolicy.trim(),
                photoPolicy: cleanedData.photoPolicy.trim(),
                tipPolicy: cleanedData.tipPolicy.trim(),
                healthSafety: cleanedData.healthSafety.filter((item) => item.trim()),
                culturalInfo: cleanedData.culturalInfo.filter((item) => item.trim()),
                seasonalVariations: cleanedData.seasonalVariations.trim(),
                localCustoms: cleanedData.localCustoms.filter((item) => item.trim()),
                notSuitableFor: cleanedData.notSuitableFor.filter((item) => item.trim()),
                needToKnow: cleanedData.needToKnow.filter((item) => item.trim()),
                itinerary: Array.isArray(cleanedData.itinerary)
                    ? cleanedData.itinerary
                        .filter((item: ItineraryItem) => item.title?.trim())
                        .map((item: ItineraryItem) => ({
                            ...item,
                            title: item.title.trim(),
                            description: item.description?.trim() || '',
                            coordinates: String(item.coordinates?.lat ?? '').trim()
                                ? {
                                    lat: Number(item.coordinates!.lat),
                                    lng: Number(item.coordinates!.lng),
                                }
                                : undefined,
                        }))
                    : [],
                faq: Array.isArray(cleanedData.faqs) ? cleanedData.faqs.filter((faq: FAQ) => faq.question?.trim() && faq.answer?.trim()) : [],
                bookingOptions: Array.isArray(syncedBookingOptions)
                    ? syncedBookingOptions
                        .filter((option: BookingOption) => option.label?.trim())
                        .map((option: BookingOption) => ({
                            ...option,
                            price: Number(option.price),
                            guestPrices: normalizeGuestPrices(option.price, option.guestPrices),
                        }))
                    : [],
                addOns: Array.isArray(cleanedData.addOns) ? cleanedData.addOns.filter((addon: AddOn) => addon.name?.trim()) : [],
                tags: typeof cleanedData.tags === 'string'
                    ? cleanedData.tags.split(',').map((t: string) => t.trim()).filter(Boolean)
                    : Array.isArray(cleanedData.tags) ? cleanedData.tags : [],
             availability: cleanedData.availability || {
                    type: 'daily',
                    availableDays: [0, 1, 2, 3, 4, 5, 6],
                    slots: [{ time: '10:00', capacity: 10 }]
                },
                metaTitle: cleanedData.metaTitle?.trim() || '',
                metaDescription: cleanedData.metaDescription?.trim() || '',
                keywords: typeof cleanedData.keywords === 'string'
                    ? cleanedData.keywords.split(',').map((t: string) => t.trim()).filter(Boolean)
                    : Array.isArray(cleanedData.keywords) ? cleanedData.keywords : [],
                attractions: Array.isArray(cleanedData.attractions) ? cleanedData.attractions.filter(Boolean) : [],
                interests: Array.isArray(cleanedData.interests) ? cleanedData.interests.filter(Boolean) : [],
                ...(hasTranslations ? { translations } : {}),
                ...(hasTranslations && tourToEdit ? { translationsBase: loadedTranslations.current } : {}),
            };

            console.log('Payload being sent:', payload);
            console.log('Attractions:', payload.attractions);
            console.log('Interests:', payload.interests);

            const apiEndpoint = tourToEdit ? `/api/admin/tours/${tourToEdit._id}` : '/api/admin/tours';
            const method = tourToEdit ? 'PUT' : 'POST';

            const response = await fetch(apiEndpoint, {
                method,
                headers: {
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify(cutoffAwareTourPayload(payload, { ...formData }, tourToEdit && loadedForm ? { ...loadedForm } : null)),
            });

            const responseData = await response.json();
            console.log('API Response:', responseData);

            if (response.ok) {
                loadedTranslations.current = translations;
                toast.success(`Tour ${tourToEdit ? 'updated' : 'created'} successfully!`);
                showUnpricedOptionsNotice(responseData?.warnings?.unpricedOptions);
                if (responseData?.data?._id) void watchTranslation('tour', String(responseData.data._id), responseData.data.title || formData.title);
                setIsPanelOpen(false);
                if (onSave) onSave();
                // router.push('/admin/tours'); // <-- THIS LINE IS REMOVED
                router.refresh();
            } else {
                const errorMessage = responseData?.error || responseData?.message || `HTTP ${response.status}: ${response.statusText}`;
                console.error('API Error:', errorMessage, responseData);
                toast.error(`Failed to save tour: ${errorMessage}`);
            }

        } catch (error) {
            console.error('Submit error:', error);
            toast.error(error instanceof Error ? error.message : 'An unexpected error occurred while saving the tour.');
        } finally {
            setIsSubmitting(false);
        }
    };

    const tabs = [
        { id: 'basic', label: 'Basic Info', icon: Info },
        { id: 'pricing', label: 'Pricing & Details', icon: CreditCard },
        { id: 'media', label: 'Media', icon: Camera },
        { id: 'content', label: 'Content', icon: Sparkles },
        { id: 'itinerary', label: 'Itinerary', icon: Map },
        { id: 'booking', label: 'Booking Options', icon: Settings },
        { id: 'addons', label: 'Add-ons', icon: Zap },
        { id: 'settings', label: 'Settings', icon: Eye },
        { id: 'translations', label: 'Translations', icon: Globe },
        { id: 'seo', label: 'SEO', icon: Globe }
    ];

    // Component for tour to show when no panel is open
    const TourOverview = () => (
        <div className="max-w-4xl mx-auto">
            <div className="bg-gradient-to-br from-white to-slate-50 backdrop-blur-sm border border-slate-200/60 rounded-2xl shadow-xl shadow-slate-200/40 p-8">
                <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6">
                    <div className="flex items-center gap-4">
                        <div className="flex items-center justify-center w-12 h-12 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl shadow-lg">
                            <FileText className="h-6 w-6 text-white" />
                        </div>
                        <div>
                            <h1 className="text-3xl font-bold bg-gradient-to-r from-slate-800 to-slate-600 bg-clip-text text-transparent">
                                {tourToEdit ? 'Edit Tour' : 'Create New Tour'}
                            </h1>
                            <p className="text-slate-500 mt-1">
                                {tourToEdit ? `Editing: ${tourToEdit.title}` : 'Fill out the form to create your tour'}
                            </p>
                        </div>
                    </div>
                    
                    <button 
                        onClick={tourToEdit ? openPanelForEdit : openPanelForCreate}
                        className="group inline-flex items-center gap-3 px-6 py-3 bg-gradient-to-r from-indigo-600 to-purple-600 text-white font-semibold rounded-xl shadow-lg hover:shadow-xl transition-all duration-200 transform hover:scale-105 active:scale-95"
                    >
                        {tourToEdit ? (
                            <>
                                <Edit className="h-5 w-5 group-hover:rotate-12 transition-transform duration-200" />
                                Edit Tour
                            </>
                        ) : (
                            <>
                                <PlusCircle className="h-5 w-5 group-hover:rotate-90 transition-transform duration-200" />
                                Create Tour
                            </>
                        )}
                    </button>
                </div>

                {tourToEdit && (
                    <div className="mt-6 pt-6 border-t border-slate-200/60 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="flex items-center gap-2 text-sm text-slate-600">
                            <Calendar className="h-4 w-4 text-indigo-500" />
                            <span className="font-medium">{tourToEdit.duration || 'No duration'}</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-slate-600">
                            <CurrencyIcon className="h-4 w-4 text-green-500" />
                            <span className="font-medium">{selectedCurrency.symbol}{tourToEdit.discountPrice || tourToEdit.price || '0'}</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-slate-600">
                            <Users className="h-4 w-4 text-blue-500" />
                            <span className="font-medium">Max {tourToEdit.maxGroupSize || 10}</span>
                        </div>
                        <div className="flex items-center gap-2 text-sm text-slate-600">
                            {tourToEdit.isPublished ? (
                                <Eye className="h-4 w-4 text-green-500" />
                            ) : (
                                <X className="h-4 w-4 text-red-500" />
                            )}
                            <span className="font-medium">{tourToEdit.isPublished ? 'Published' : 'Draft'}</span>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );

    return (
        <div className="space-y-8">
            {!isPanelOpen && <TranslationRunNotice modelType="tour" entityId={tourToEdit?._id as string | undefined} />}
            {!isPanelOpen && listsFailed && <ReadFailed compact what="The lists of destinations, categories and attractions" onRetry={() => setListsTry((count) => count + 1)} />}
            {!isPanelOpen && TourOverview()}
            
            {/* Backdrop Overlay */}
            <AnimatePresence>
                {isPanelOpen && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm"
                        data-testid="tour-editor-backdrop"
                        aria-hidden="true"
                    />
                )}
            </AnimatePresence>

            {/* Enhanced Slide Panel */}
            <AnimatePresence>
                {isPanelOpen && (
                    <motion.div
                        initial={{ x: '100%' }}
                        animate={{ x: 0 }}
                        exit={{ x: '100%' }}
                        transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                        className="fixed top-0 right-0 h-full w-full max-w-5xl bg-white z-50 shadow-2xl flex flex-col"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="tour-editor-title"
                    >
                        {/* Panel Header */}
                        <div className="flex items-center justify-between p-8 border-b border-slate-200 bg-gradient-to-r from-slate-50 to-white">
                            <div className="flex items-center gap-3">
                                <div className="flex items-center justify-center w-10 h-10 bg-gradient-to-br from-indigo-500 to-purple-600 rounded-xl shadow-sm">
                                    {tourToEdit ? <Edit className="h-5 w-5 text-white" /> : <PlusCircle className="h-5 w-5 text-white" />}
                                </div>
                                <div>
                                    <h2 id="tour-editor-title" className="text-xl font-bold text-slate-800">
                                        {tourToEdit ? 'Edit Tour' : 'Create New Tour'}
                                    </h2>
                                    <p className="text-sm text-slate-500">
                                        {tourToEdit ? `Editing: ${tourToEdit.title}` : 'Fill out the form to create your tour'}
                                    </p>
                                </div>
                            </div>
                            <button 
                                type="button"
                                onClick={() => setIsPanelOpen(false)} 
                                aria-label="Close tour editor"
                                className="flex items-center justify-center w-10 h-10 rounded-xl text-slate-500 hover:bg-slate-100 hover:text-slate-700 transition-all duration-200"
                            >
                                <X size={20} />
                            </button>
                        </div>

                        {/* Tab Navigation */}
                        <div className="flex border-b border-slate-200 bg-slate-50 px-8 overflow-x-auto">
                            {tabs.map((tab) => {
                                const Icon = tab.icon;
                                return (
                                    <button
                                        key={tab.id}
                                        onClick={() => setActiveTab(tab.id)}
                                        className={`flex items-center gap-2 px-4 py-3 font-medium text-sm transition-all duration-200 whitespace-nowrap ${
                                            activeTab === tab.id
                                                ? 'text-indigo-600 border-b-2 border-indigo-600 bg-white'
                                                : 'text-slate-600 hover:text-slate-900'
                                        }`}
                                    >
                                        <Icon className="h-4 w-4" />
                                        {tab.label}
                                    </button>
                                );
                            })}
                        </div>

                        {/* Form Content */}
                        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto">
                            {listsFailed && <div className="px-6 pt-4"><ReadFailed compact what="The lists of destinations, categories and attractions" onRetry={() => setListsTry((count) => count + 1)} /></div>}
                            <div className="p-8 space-y-8">
                                <TranslationRunNotice modelType="tour" entityId={tourToEdit?._id as string | undefined} />
                                {/* Basic Info Tab */}
                                {activeTab === 'basic' && (
                                    <div className="space-y-6">
                                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                            <div className="space-y-3">
                                                <FormLabel icon={Sparkles} required>Title</FormLabel>
                                                <input 
                                                    name="title" 
                                                    value={formData.title || ''} 
                                                    onChange={handleChange} 
                                                    className={`${inputBase} text-lg font-medium`} 
                                                    placeholder="e.g., 1-Hour Amsterdam Canal Cruise" 
                                                    required 
                                                />
                                                <SmallHint>Make the title descriptive — it will appear on listing pages and search results.</SmallHint>
                                            </div>
                                            <div className="space-y-3">
                                                <FormLabel icon={Tag} required>URL Slug</FormLabel>
                                                <input
                                                    name="slug"
                                                    value={formData.slug || ''}
                                                    onChange={handleChange}
                                                    className={inputBase}
                                                    placeholder="auto-generated-from-title"
                                                    required
                                                />
                                                <div className="flex items-center gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg">
                                                    <span className="text-xs font-medium text-slate-500">Preview:</span>
                                                    <span className="text-xs font-mono text-slate-700 bg-white px-2 py-1 rounded border">
                                                        {contentPath(
                                                            'tour',
                                                            formData.slug || 'your-slug',
                                                            formData.urlType,
                                                            formData.urlType === 'city'
                                                                ? destinations.find(d => d._id === formData.destination)?.slug || '{destination}'
                                                                : undefined,
                                                            formData.parentPage?.slug,
                                                        )}
                                                    </span>
                                                </div>
                                            </div>
                                            <div className="space-y-3">
                                                <FormLabel icon={Globe}>URL Type</FormLabel>
                                                <div className="relative">
                                                    <Globe className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                    <select
                                                        name="urlType"
                                                        value={formData.urlType || 'default'}
                                                        onChange={handleChange}
                                                        className={`${inputBase} pl-10 appearance-none cursor-pointer`}
                                                    >
                                                        {selectableUrlTypes(savedUrlType ?? 'direct').map((ut) => (
                                                            <option key={ut} value={ut}>{URL_TYPE_LABELS[ut]}</option>
                                                        ))}
                                                    </select>
                                                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 pointer-events-none" />
                                                </div>
                                                <SmallHint>Choose the public URL shape. Changing it 301-redirects the old URL.</SmallHint>
                                            </div>
                                        </div>

                                        <ContentNavigationFields
                                            breadcrumbLabel={formData.breadcrumbLabel}
                                            parentPage={formData.parentPage}
                                            onBreadcrumbLabelChange={(breadcrumbLabel) => setFormData((prev) => ({ ...prev, breadcrumbLabel }))}
                                            onParentPageChange={(parentPage) => setFormData((prev) => ({ ...prev, parentPage }))}
                                            excludeId={tourToEdit?._id}
                                        />

                                        <div className="space-y-3">
                                            <FormLabel icon={FileText} required>Short Description</FormLabel>
                                            <textarea 
                                                name="description" 
                                                value={formData.description || ''} 
                                                onChange={handleChange} 
                                                rows={3} 
                                                className={`${textareaBase} resize-none`} 
                                                placeholder="Short summary that appears on the listing" 
                                                required
                                            />
                                        </div>

                                        <div className="space-y-3">
                                            <FormLabel icon={FileText}>Long Description</FormLabel>
                                            <textarea 
                                                name="longDescription" 
                                                value={formData.longDescription || ''} 
                                                onChange={handleChange} 
                                                rows={5} 
                                                className={textareaBase} 
                                                placeholder="Full description shown on the tour detail page" 
                                            />
                                        </div>

                                        {/* Location & Category */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                            <div className="space-y-3">
                                                <FormLabel icon={MapPin} required>Destination</FormLabel>
                                                <div className="relative">
                                                    <MapPin className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                    <select 
                                                        name="destination" 
                                                        value={formData.destination} 
                                                        onChange={handleChange} 
                                                        className={`${inputBase} pl-10 appearance-none cursor-pointer`}
                                                        required
                                                    >
                                                        <option value="">Select a Destination</option>
                                                        {destinations.map(d => <option key={d._id} value={d._id}>{d.name}</option>)}
                                                    </select>
                                                    <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 pointer-events-none" />
                                                </div>
                                            </div>
                                            <div className="space-y-3">
                                                <FormLabel icon={Grid3x3} required>Categories</FormLabel>
                                                <SearchableCheckboxList
                                                    options={categories.map((cat) => ({ id: String(cat._id), label: cat.name }))}
                                                    selectedIds={(formData.category || []).map(String)}
                                                    onToggle={(id) => handleMultiSelectChange('category', id)}
                                                    emptyLabel="No categories available"
                                                    searchPlaceholder="Search categories…"
                                                />
                                                <SmallHint>Select one or more categories for this tour</SmallHint>
                                            </div>
                                        </div>

                                        {/* Attractions & Interests Multi-Select */}
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                            {/* Attractions */}
                                            <div className="space-y-3">
                                                <FormLabel icon={MapPin}>Attractions</FormLabel>
                                                <SearchableCheckboxList
                                                    options={attractions.map((attr) => ({ id: String(attr._id), label: attr.title }))}
                                                    selectedIds={(formData.attractions || []).map(String)}
                                                    onToggle={(id) => handleMultiSelectChange('attractions', id)}
                                                    emptyLabel="No attractions available"
                                                    searchPlaceholder="Search attractions…"
                                                />
                                                <SmallHint>Select attractions related to this tour</SmallHint>
                                            </div>

                                            {/* Catalogue pages */}
                                            <div className="space-y-3">
                                                <FormLabel icon={Star}>Category 2</FormLabel>
                                                <SearchableCheckboxList
                                                    options={interests.map((interest) => ({ id: String(interest._id), label: interest.title }))}
                                                    selectedIds={(formData.interests || []).map(String)}
                                                    onToggle={(id) => handleMultiSelectChange('interests', id)}
                                                    emptyLabel="No catalogue pages available"
                                                    searchPlaceholder="Search Category 2 pages…"
                                                />
                                                <SmallHint>Select catalogue pages that should feature this tour</SmallHint>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {/* Pricing & Details Tab */}
                                {activeTab === 'pricing' && (
                                    <div className="space-y-6">
                                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                            <div className="space-y-3">
                                                <FormLabel icon={CurrencyIcon} required>Base Price ({selectedCurrency.symbol})</FormLabel>
                                                <div className="relative">
                                                    <CurrencyIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                    <input
                                                        name="discountPrice"
                                                        type="number"
                                                        step="0.01"
                                                        value={formData.discountPrice}
                                                        onChange={handleChange}
                                                        className={`${inputBase} pl-10`}
                                                        placeholder="15.50"
                                                        required
                                                    />
                                                </div>
                                            </div>
                                            <div className="space-y-3">
                                                <FormLabel icon={Percent}>Discount %</FormLabel>
                                                <input
                                                    name="discountPercent"
                                                    type="number"
                                                    min="0"
                                                    max="100"
                                                    step="1"
                                                    value={formData.discountPercent}
                                                    onChange={handleChange}
                                                    className={inputBase}
                                                    placeholder="e.g. 15"
                                                />
                                                <SmallHint>
                                                    Automatically applies to the Base Price and universal slot prices. Booking options apply it when their checkbox is enabled.
                                                </SmallHint>
                                                {Number(formData.discountPercent) > 0 && Number(formData.discountPrice) >= 0 && (
                                                    <p className="text-xs font-semibold text-emerald-700" data-testid="discounted-base-price-preview">
                                                        Customer price: <span className="line-through text-slate-500">{selectedCurrency.symbol}{Number(formData.discountPrice).toFixed(2)}</span>{' '}
                                                        {selectedCurrency.symbol}{applyDiscountPercent(Number(formData.discountPrice), Number(formData.discountPercent)).toFixed(2)}
                                                    </p>
                                                )}
                                            </div>
                                            <div className="space-y-3">
                                                <FormLabel icon={Tag}>Tags (comma separated)</FormLabel>
                                                <input 
                                                    name="tags" 
                                                    value={formData.tags} 
                                                    onChange={handleChange} 
                                                    className={inputBase} 
                                                    placeholder="e.g., Staff Favourite, -25%, New" 
                                                />
                                            </div>
                                        </div>

                                        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/60 p-5">
                                            <div className="mb-4">
                                                <p className="text-sm font-semibold text-slate-800">Guest prices for RevenuePilot</p>
                                                <p className="mt-1 text-xs leading-5 text-slate-600">
                                                    Adult follows the discount price above. Enter both child and infant prices to make this tour eligible for verified dynamic-pricing mappings. Leave both blank to keep catalogue-ratio display fallback only.
                                                </p>
                                            </div>
                                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                                                <div className="space-y-2">
                                                    <label className="block text-sm font-medium text-slate-700">Adult ({selectedCurrency.symbol})</label>
                                                    <input type="number" value={formData.discountPrice} disabled className={`${inputBase} bg-slate-100`} aria-label="Adult price follows discount price" />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="block text-sm font-medium text-slate-700">Child ({selectedCurrency.symbol})</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={formData.revenueGuestPrices?.child ?? ''}
                                                        onChange={(event) => setFormData((current) => ({
                                                            ...current,
                                                            revenueGuestPrices: { child: event.target.value, infant: current.revenueGuestPrices?.infant ?? '' },
                                                        }))}
                                                        className={inputBase}
                                                        placeholder="0.00"
                                                    />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="block text-sm font-medium text-slate-700">Infant ({selectedCurrency.symbol})</label>
                                                    <input
                                                        type="number"
                                                        min="0"
                                                        step="0.01"
                                                        value={formData.revenueGuestPrices?.infant ?? ''}
                                                        onChange={(event) => setFormData((current) => ({
                                                            ...current,
                                                            revenueGuestPrices: { child: current.revenueGuestPrices?.child ?? '', infant: event.target.value },
                                                        }))}
                                                        className={inputBase}
                                                        placeholder="0.00"
                                                    />
                                                </div>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                                            <div className="space-y-3">
                                                <FormLabel icon={Timer} required>Duration</FormLabel>
                                                <input 
                                                    name="duration" 
                                                    value={formData.duration} 
                                                    onChange={handleChange} 
                                                    className={inputBase} 
                                                    placeholder="e.g., 6 hours" 
                                                    required 
                                                />
                                            </div>
                                            <div className="space-y-3">
                                                <FormLabel icon={Mountain}>Difficulty</FormLabel>
                                                <input 
                                                    name="difficulty" 
                                                    value={formData.difficulty} 
                                                    onChange={handleChange} 
                                                    className={inputBase} 
                                                    placeholder="e.g., Easy, Moderate" 
                                                />
                                            </div>
                                            <div className="space-y-3">
                                                <FormLabel icon={Users}>Max Group Size</FormLabel>
                                                <input 
                                                    name="maxGroupSize" 
                                                    type="number" 
                                                    value={formData.maxGroupSize} 
                                                    onChange={handleChange} 
                                                    className={inputBase} 
                                                    placeholder="10" 
                                                />
                                            </div>
                                            <div className="flex items-center justify-center">
                                                <label className="flex items-center gap-3 cursor-pointer">
                                                    <input 
                                                        id="isPublished" 
                                                        name="isPublished" 
                                                        type="checkbox" 
                                                        checked={formData.isPublished} 
                                                        onChange={handleChange} 
                                                        className="w-5 h-5 rounded-lg border-slate-300 text-indigo-600 focus:ring-indigo-500 focus:ring-2" 
                                                    />
                                                    <div className="flex items-center gap-2">
                                                        <Eye className="h-4 w-4 text-slate-500" />
                                                        <span className="text-sm font-semibold text-slate-700">Published</span>
                                                    </div>
                                                </label>
                                            </div>
                                        </div>

                                        <div className="rounded-2xl border border-indigo-100 bg-indigo-50/40 p-5 sm:p-6">
                                            <div className="mb-5">
                                                <h3 className="text-lg font-bold text-slate-900">Availability &amp; scheduling</h3>
                                                <p className="mt-1 text-sm text-slate-600">
                                                    Set operating days and universal time slots here. Each booking option can use all or only some slots and may override a slot price.
                                                </p>
                                            </div>
                                            <BookingCutoffFields value={formData.bookingCutoffMinutes} onChange={bookingCutoffMinutes => setFormData(prev => ({ ...prev, bookingCutoffMinutes }))} />
                                            {formData.availability && (
                                            <AvailabilityManager
                                                availability={formData.availability}
                                                setAvailability={setAvailability}
                                                CurrencyIcon={CurrencyIcon}
                                            />
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Media Tab */}
                                {activeTab === 'media' && (
                                    <div className="space-y-8">
                                        {/* Main Image */}
                                        <div className="space-y-4">
                                            <FormLabel icon={ImageIcon}>Main Image</FormLabel>
                                            
                                            {formData.image ? (
                                                <div className="group relative overflow-hidden rounded-2xl border-2 border-slate-200">
                                                    <Image
                                                        src={formData.image} 
                                                        alt="Main tour preview" 
                                                        width={1200}
                                                        height={256}
                                                        unoptimized
                                                        className="w-full h-64 object-cover" 
                                                    />
                                                    <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity duration-200 flex items-center justify-center">
                                                        <button 
                                                            type="button" 
                                                            onClick={() => setFormData((p) => ({
                                                                ...p,
                                                                image: '',
                                                                imageMetadata: p.imageMetadata.filter((item) => item.url !== p.image),
                                                            }))}
                                                            className="flex items-center gap-2 px-4 py-2 bg-red-500 text-white rounded-xl font-semibold hover:bg-red-600 transition-colors duration-200"
                                                        >
                                                            <Trash2 size={16} />
                                                            Remove Image
                                                        </button>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="border-2 border-dashed border-slate-300 rounded-2xl p-8 text-center hover:border-indigo-400 hover:bg-indigo-50/50 transition-all duration-200">
                                                    <div className="space-y-4">
                                                        <div className="flex items-center justify-center w-16 h-16 mx-auto bg-gradient-to-br from-indigo-100 to-purple-100 rounded-2xl">
                                                            <UploadCloud className="h-8 w-8 text-indigo-600" />
                                                        </div>
                                                        
                                                        <div className="space-y-2">
                                                            <div className="flex justify-center">
                                                                <label 
                                                                    htmlFor="main-image-upload" 
                                                                    className="relative cursor-pointer bg-gradient-to-r from-indigo-600 to-purple-600 text-white font-semibold px-6 py-3 rounded-xl hover:from-indigo-700 hover:to-purple-700 transition-all duration-200 transform hover:scale-105"
                                                                >
                                                                    <span>Upload Main Image</span>
                                                                    <input 
                                                                        id="main-image-upload" 
                                                                        name="main-image-upload" 
                                                                        type="file" 
                                                                        className="sr-only" 
                                                                        onChange={(e) => handleImageUpload(e, true)} 
                                                                        accept="image/*" 
                                                                        disabled={isUploading} 
                                                                    />
                                                                </label>
                                                            </div>
                                                            <p className="text-xs text-slate-500">PNG, JPG, GIF up to 10MB</p>
                                                            {isUploading && (
                                                                <div className="flex items-center justify-center gap-2 text-indigo-600">
                                                                    <Loader2 className="h-4 w-4 animate-spin" />
                                                                    <span className="text-sm font-medium">Uploading...</span>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>
                                            )}
                                            {formData.image && (
                                                <ImageSeoFields
                                                    url={formData.image}
                                                    value={formData.imageMetadata.find((item) => item.url === formData.image)}
                                                    onChange={updateImageMetadata}
                                                />
                                            )}
                                        </div>

                                        {/* Gallery Images */}
                                        <div className="space-y-4">
                                            <div className="flex items-center justify-between">
                                                <FormLabel icon={Grid3x3}>Gallery Images</FormLabel>
                                                <label 
                                                    htmlFor="gallery-upload" 
                                                    className="flex items-center gap-2 px-4 py-2 text-sm text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                                                >
                                                    <Plus className="h-4 w-4" />
                                                    Add Images
                                                    <input 
                                                        id="gallery-upload" 
                                                        type="file" 
                                                        accept="image/*" 
                                                        multiple
                                                        onChange={(e) => handleImageUpload(e, false)} 
                                                        className="sr-only"
                                                        disabled={isUploading}
                                                    />
                                                </label>
                                            </div>
                                            
                                            {formData.images.length > 0 ? (
                                                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
                                                    {formData.images.map((img: string, i: number) => (
                                                        <div key={`${img}-${i}`} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-2">
                                                            <div className="relative group">
                                                                <Image
                                                                    src={img}
                                                                    alt={formData.imageMetadata.find((item) => item.url === img)?.alt || `Gallery ${i + 1}`}
                                                                    title={formData.imageMetadata.find((item) => item.url === img)?.title || undefined}
                                                                    width={320}
                                                                    height={128}
                                                                    unoptimized
                                                                    className="w-full h-32 object-cover rounded-lg shadow-sm group-hover:shadow-md transition-all"
                                                                />
                                                                <button
                                                                    type="button"
                                                                    onClick={() => removeGalleryImage(img)}
                                                                    className="absolute -top-2 -right-2 bg-red-500 text-white rounded-full w-6 h-6 flex items-center justify-center text-xs hover:bg-red-600 transition-all shadow-lg"
                                                                    aria-label={`Remove gallery image ${i + 1}`}
                                                                >
                                                                    <X className="w-3 h-3" />
                                                                </button>
                                                            </div>
                                                            <ImageSeoFields
                                                                compact
                                                                url={img}
                                                                value={formData.imageMetadata.find((item) => item.url === img)}
                                                                onChange={updateImageMetadata}
                                                            />
                                                        </div>
                                                    ))}
                                                </div>
                                            ) : (
                                                <div className="text-center py-8 text-slate-500">
                                                    <Grid3x3 className="h-12 w-12 mx-auto mb-4 text-slate-300" />
                                                    <p>No gallery images yet. Click &quot;Add Images&quot; to upload one or more photos.</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {/* Content Tab */}
                                {activeTab === 'content' && (
                                    <div className="space-y-8">
                                        {/* Highlights & Includes */}
                                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                                            <div className="space-y-4">
                                                <FormLabel icon={Star}>Highlights</FormLabel>
                                                <div className="space-y-3">
                                                    {formData.highlights.map((h: string, i: number) => (
                                                        <div key={i} className="flex items-center gap-3">
                                                            <div className="flex-1 relative">
                                                                <input 
                                                                    value={h} 
                                                                    onChange={(e) => handleListChange(i, e.target.value, 'highlights')} 
                                                                    className={inputBase} 
                                                                    placeholder={`Highlight ${i + 1}`} 
                                                                />
                                                            </div>
                                                            <button 
                                                                type="button" 
                                                                disabled={formData.highlights.length <= 1} 
                                                                onClick={() => removeListItem(i, 'highlights')} 
                                                                className="flex items-center justify-center w-10 h-10 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all duration-200 disabled:opacity-30"
                                                            >
                                                                <Minus className="w-5 h-5" />
                                                            </button>
                                                        </div>
                                                    ))}
                                                    <button 
                                                        type="button" 
                                                        onClick={() => addListItem('highlights')} 
                                                        className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-indigo-600 bg-gradient-to-r from-indigo-50 to-purple-50 border-2 border-dashed border-indigo-300 rounded-xl hover:from-indigo-100 hover:to-purple-100 hover:border-indigo-400 transition-all duration-200"
                                                    >
                                                        <Plus className="w-4 h-4" /> Add Highlight
                                                    </button>
                                                </div>
                                            </div>
                                            
                                            <div className="space-y-4">
                                                <FormLabel icon={Check}>What&apos;s Included</FormLabel>
                                                <div className="space-y-3">
                                                    {formData.includes.map((it: string, i: number) => (
                                                        <div key={i} className="flex items-center gap-3">
                                                            <div className="flex-1">
                                                                <input 
                                                                    value={it} 
                                                                    onChange={(e) => handleListChange(i, e.target.value, 'includes')} 
                                                                    className={inputBase} 
                                                                    placeholder={`Included item ${i + 1}`} 
                                                                />
                                                            </div>
                                                            <button 
                                                                type="button" 
                                                                disabled={formData.includes.length <= 1} 
                                                                onClick={() => removeListItem(i, 'includes')} 
                                                                className="flex items-center justify-center w-10 h-10 text-red-400 hover:text-red-600 hover:bg-red-50 rounded-xl transition-all duration-200 disabled:opacity-30"
                                                            >
                                                                <Minus className="w-5 h-5" />
                                                            </button>
                                                        </div>
                                                    ))}
                                                    <button 
                                                        type="button" 
                                                        onClick={() => addListItem('includes')} 
                                                        className="w-full flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold text-indigo-600 bg-gradient-to-r from-indigo-50 to-purple-50 border-2 border-dashed border-indigo-300 rounded-xl hover:from-indigo-100 hover:to-purple-100 hover:border-indigo-400 transition-all duration-200"
                                                    >
                                                        <Plus className="w-4 h-4" /> Add Item
                                                    </button>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Detailed Inclusions */}
                                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                                            <div className="space-y-3">
                                                <FormLabel icon={Check}>What&apos;s Included (List)</FormLabel>
                                                <textarea 
                                                    value={formData.whatsIncluded.join('\n')} 
                                                    onChange={(e) => handleTextAreaArrayChange('whatsIncluded', e)}
                                                    rows={6} 
                                                    className={textareaBase} 
                                                    placeholder="Enter each item on a new line"
                                                />
                                                <SmallHint>Each line will be a separate item in the list.</SmallHint>
                                            </div>
                                            <div className="space-y-3">
                                                <FormLabel icon={X}>What&apos;s Not Included (List)</FormLabel>
                                                <textarea 
                                                    value={formData.whatsNotIncluded.join('\n')} 
                                                    onChange={(e) => handleTextAreaArrayChange('whatsNotIncluded', e)}
                                                    rows={6} 
                                                    className={textareaBase} 
                                                    placeholder="Enter each item on a new line"
                                                />
                                                <SmallHint>Each line will be a separate item in the list.</SmallHint>
                                            </div>
                                        </div>

                                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-5 sm:p-6 space-y-6">
                                            <div>
                                                <h3 className="text-lg font-bold text-slate-900">Practical information</h3>
                                                <p className="mt-1 text-sm text-slate-600">
                                                    These fields replace the generic storefront copy. Leave a field empty to hide that detail.
                                                </p>
                                            </div>
                                            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                                                <ContentTextarea
                                                    label="What to Bring"
                                                    value={formData.whatToBring.join('\n')}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, whatToBring: value.split('\n') }))}
                                                    placeholder={"Hat and sunscreen\nValid ID"}
                                                    list
                                                    defaultKey="whatToBring"
                                                />
                                                <ContentTextarea
                                                    label="What to Wear"
                                                    value={formData.whatToWear.join('\n')}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, whatToWear: value.split('\n') }))}
                                                    placeholder={"Comfortable shoes\nModest clothing for religious sites"}
                                                    list
                                                    defaultKey="whatToWear"
                                                />
                                                <ContentTextarea
                                                    label="Not Suitable For"
                                                    value={formData.notSuitableFor.join('\n')}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, notSuitableFor: value.split('\n') }))}
                                                    placeholder="Travelers with severe mobility limitations"
                                                    list
                                                    defaultKey="notSuitableFor"
                                                />
                                                <ContentTextarea
                                                    label="Need to Know"
                                                    value={formData.needToKnow.join('\n')}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, needToKnow: value.split('\n') }))}
                                                    placeholder={"Bring the booking confirmation\nPickup time is confirmed the evening before"}
                                                    list
                                                    defaultKey="needToKnow"
                                                />
                                                <ContentTextarea
                                                    label="Accessibility Info"
                                                    value={formData.accessibilityInfo.join('\n')}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, accessibilityInfo: value.split('\n') }))}
                                                    placeholder="Wheelchair access is available with advance notice"
                                                    list
                                                    defaultKey="accessibilityInfo"
                                                />
                                                <ContentTextarea
                                                    label="Health & Safety"
                                                    value={formData.healthSafety.join('\n')}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, healthSafety: value.split('\n') }))}
                                                    placeholder={"First-aid-trained guide\nEmergency procedures in place"}
                                                    list
                                                    defaultKey="healthSafety"
                                                />
                                                <ContentTextarea
                                                    label="Cultural Highlights"
                                                    value={formData.culturalInfo.join('\n')}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, culturalInfo: value.split('\n') }))}
                                                    placeholder="Local history and traditions"
                                                    list
                                                    defaultKey="culturalInfo"
                                                />
                                                <ContentTextarea
                                                    label="Local Customs"
                                                    value={formData.localCustoms.join('\n')}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, localCustoms: value.split('\n') }))}
                                                    placeholder="Dress respectfully at religious sites"
                                                    list
                                                    defaultKey="localCustoms"
                                                />
                                                <ContentTextarea
                                                    label="Physical Requirements"
                                                    value={formData.physicalRequirements}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, physicalRequirements: value }))}
                                                    placeholder="Describe walking, stairs, swimming, or fitness requirements"
                                                    defaultKey="physicalRequirements"
                                                />
                                                <ContentTextarea
                                                    label="Meeting Point"
                                                    value={formData.meetingPoint}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, meetingPoint: value }))}
                                                    placeholder="Exact pickup or meeting location shown on the storefront map"
                                                />
                                                <ContentTextarea
                                                    label="Transportation Details"
                                                    value={formData.transportationDetails}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, transportationDetails: value }))}
                                                    placeholder="Pickup area, vehicle type, and transfer details"
                                                    defaultKey="transportationDetails"
                                                />
                                                <ContentTextarea
                                                    label="Meal Information"
                                                    value={formData.mealInfo}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, mealInfo: value }))}
                                                    placeholder="Included meals and dietary options"
                                                    defaultKey="mealInfo"
                                                />
                                                <ContentTextarea
                                                    label="Weather Policy"
                                                    value={formData.weatherPolicy}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, weatherPolicy: value }))}
                                                    placeholder="What happens in poor weather"
                                                    defaultKey="weatherPolicy"
                                                />
                                                <ContentTextarea
                                                    label="Photography Policy"
                                                    value={formData.photoPolicy}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, photoPolicy: value }))}
                                                    placeholder="Photography rules and restrictions"
                                                    defaultKey="photoPolicy"
                                                />
                                                <ContentTextarea
                                                    label="Gratuity Policy"
                                                    value={formData.tipPolicy}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, tipPolicy: value }))}
                                                    placeholder="Whether gratuities are included or optional"
                                                    defaultKey="tipPolicy"
                                                />
                                                <ContentTextarea
                                                    label="Seasonal Variations"
                                                    value={formData.seasonalVariations}
                                                    onChange={(value) => setFormData((prev) => ({ ...prev, seasonalVariations: value }))}
                                                    placeholder="Explain seasonal schedule or experience changes"
                                                    defaultKey="seasonalVariations"
                                                />
                                            </div>
                                        </div>

                                        {/* FAQs */}
                                        <div className="space-y-6">
                                            <FormLabel icon={HelpCircle}>Frequently Asked Questions</FormLabel>
                                            {formData.faqs.map((faq: FAQ, i: number) => (
                                                <div 
                                                    key={i} 
                                                    className={`bg-white border rounded-xl overflow-hidden transition-all duration-200 ${
                                                        expandedFaqIndex === i ? 'border-purple-500 shadow-lg' : 'border-slate-200 hover:border-indigo-300'
                                                    }`}
                                                >
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleFaqItem(i)}
                                                        className="bg-slate-50 w-full text-left px-6 py-4 border-b border-slate-200 flex items-center justify-between transition-colors hover:bg-slate-100"
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            <div className="flex items-center justify-center w-8 h-8 bg-purple-100 text-purple-600 rounded-lg font-bold text-sm">
                                                                {i + 1}
                                                            </div>
                                                            <h4 className="font-semibold text-slate-900">FAQ {i + 1}</h4>
                                                        </div>
                                                        <ChevronDown className={`h-5 w-5 text-slate-500 transform transition-transform duration-200 ${expandedFaqIndex === i ? 'rotate-180' : ''}`} />
                                                    </button>
                                                    <div className={`overflow-hidden transition-all duration-300 ${expandedFaqIndex === i ? 'max-h-[1000px] opacity-100 p-6' : 'max-h-0 opacity-0 p-0'}`}>
                                                        <div className="space-y-4">
                                                            <div className="space-y-2">
                                                                <label className="text-xs font-medium text-slate-500">Question</label>
                                                                <input 
                                                                    value={faq.question} 
                                                                    onChange={(e) => handleFAQChange(i, 'question', e.target.value)}
                                                                    className={inputBase} 
                                                                    placeholder="Question" 
                                                                />
                                                            </div>
                                                            <div className="space-y-2">
                                                                <label className="text-xs font-medium text-slate-500">Answer</label>
                                                                <textarea 
                                                                    value={faq.answer} 
                                                                    onChange={(e) => handleFAQChange(i, 'answer', e.target.value)}
                                                                    className={`${textareaBase} resize-none`} 
                                                                    rows={3}
                                                                    placeholder="Answer" 
                                                                />
                                                            </div>
                                                        </div>
                                                        <div className="mt-4 text-right">
                                                            <button
                                                                type="button"
                                                                disabled={formData.faqs.length <= 1}
                                                                onClick={() => removeFAQ(i)}
                                                                className="inline-flex items-center gap-2 text-red-600 font-medium px-4 py-2 rounded-lg hover:bg-red-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                                            >
                                                                <XCircle className="w-5 h-5" />
                                                                <span>Remove FAQ</span>
                                                            </button>
                                                        </div>
                                                    </div>
                                                </div>
                                            ))}
                                            <button 
                                                type="button" 
                                                onClick={addFAQ} 
                                                className="w-full flex items-center justify-center gap-2 px-4 py-4 text-sm font-semibold text-indigo-600 bg-gradient-to-r from-indigo-50 to-purple-50 border-2 border-dashed border-indigo-300 rounded-xl hover:from-indigo-100 hover:to-purple-100 hover:border-indigo-400 transition-all duration-200"
                                            >
                                                <Plus className="w-4 h-4" /> Add FAQ
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {/* Itinerary Tab */}
                                {activeTab === 'itinerary' && (
                                    <div className="space-y-6">
                                        <FormLabel icon={Map}>Itinerary</FormLabel>
                                        {formData.itinerary.map((day: ItineraryItem, i: number) => (
                                            <div 
                                                key={i} 
                                                className={`bg-white border rounded-xl overflow-hidden transition-all duration-200 ${
                                                    expandedItineraryIndex === i ? 'border-indigo-500 shadow-lg' : 'border-slate-200 hover:border-indigo-300'
                                                }`}
                                            >
                                                <div className="bg-slate-50 border-b border-slate-200 flex items-center gap-2 pr-4 transition-colors hover:bg-slate-100">
                                                    <button
                                                        type="button"
                                                        onClick={() => toggleItineraryItem(i)}
                                                        className="flex-1 text-left px-6 py-4 flex items-center justify-between gap-3"
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            <div className="flex items-center justify-center w-8 h-8 bg-indigo-100 text-indigo-600 rounded-lg font-bold text-sm">
                                                                {i + 1}
                                                            </div>
                                                            <h4 className="font-semibold text-slate-900">{day.title?.trim() || `Step ${i + 1}`}</h4>
                                                        </div>
                                                        <ChevronDown className={`h-5 w-5 text-slate-500 transform transition-transform duration-200 ${expandedItineraryIndex === i ? 'rotate-180' : ''}`} />
                                                    </button>
                                                    {/* Reorder controls: steps are numbered by position, so moving
                                                        one renumbers the whole list. */}
                                                    <div className="flex flex-col gap-0.5">
                                                        <button
                                                            type="button"
                                                            onClick={() => moveItineraryItem(i, -1)}
                                                            disabled={i === 0}
                                                            aria-label={`Move step ${i + 1} up`}
                                                            title="Move up"
                                                            className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                                                        >
                                                            <ChevronUp className="h-4 w-4" />
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => moveItineraryItem(i, 1)}
                                                            disabled={i === formData.itinerary.length - 1}
                                                            aria-label={`Move step ${i + 1} down`}
                                                            title="Move down"
                                                            className="rounded border border-slate-200 bg-white p-1 text-slate-600 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                                                        >
                                                            <ChevronDown className="h-4 w-4" />
                                                        </button>
                                                    </div>
                                                </div>
                                                <div className={`overflow-hidden transition-all duration-300 ${expandedItineraryIndex === i ? 'max-h-[1000px] opacity-100 p-6' : 'max-h-0 opacity-0 p-0'}`}>
                                                   <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
  <div className="space-y-2">
    <label className="text-xs font-medium text-slate-500">Title</label>
    <input 
      value={day.title} 
      onChange={(e) => handleItineraryChange(i, 'title', e.target.value)}
      className={inputBase} 
      placeholder="Step title"
    />
  </div>
  <div className="space-y-2">
    <label className="text-xs font-medium text-slate-500">Icon</label>
    <select 
      value={day.icon || 'location'} 
      onChange={(e) => handleItineraryChange(i, 'icon', e.target.value)}
      className={`${inputBase} appearance-none cursor-pointer`}
    >
      <option value="location">Location</option>
      <option value="transport">Transport</option>
      <option value="monument">Monument</option>
      <option value="camera">Photo Stop</option>
      <option value="food">Food</option>
      <option value="time">Time</option>
    </select>
  </div>
  <div className="space-y-2">
    <label className="text-xs font-medium text-slate-500">Description</label>
    <textarea
      value={day.description}
      onChange={(e) => handleItineraryChange(i, 'description', e.target.value)}
      className={`${textareaBase} resize-none`}
      rows={2}
      placeholder="Step description"
    />
  </div>
  <div className="space-y-2">
    <label className="text-xs font-medium text-slate-500">Start time</label>
    <input
      value={day.time || ''}
      onChange={(e) => handleItineraryChange(i, 'time', e.target.value)}
      className={inputBase}
      placeholder="e.g. 08:00 AM"
    />
  </div>
  <div className="space-y-2">
    <label className="text-xs font-medium text-slate-500">Duration</label>
    <input
      value={day.duration || ''}
      onChange={(e) => handleItineraryChange(i, 'duration', e.target.value)}
      className={inputBase}
      placeholder="e.g. 1.5 hours"
    />
  </div>
  <div className="space-y-2">
    <label className="text-xs font-medium text-slate-500">Location</label>
    <input
      value={day.location || ''}
      onChange={(e) => handleItineraryChange(i, 'location', e.target.value)}
      className={inputBase}
      placeholder="e.g. Egyptian Museum"
    />
  </div>
  <div className="space-y-2">
    <label className="text-xs font-medium text-slate-500">Latitude <span className="font-normal">(map pin)</span></label>
    <input
      type="number"
      inputMode="decimal"
      min="-90"
      max="90"
      step="any"
      value={day.coordinates?.lat ?? ''}
      onChange={(e) => handleItineraryCoordinateChange(i, 'lat', e.target.value)}
      className={inputBase}
      placeholder="e.g. 30.0478"
    />
  </div>
  <div className="space-y-2">
    <label className="text-xs font-medium text-slate-500">Longitude <span className="font-normal">(map pin)</span></label>
    <input
      type="number"
      inputMode="decimal"
      min="-180"
      max="180"
      step="any"
      value={day.coordinates?.lng ?? ''}
      onChange={(e) => handleItineraryCoordinateChange(i, 'lng', e.target.value)}
      className={inputBase}
      placeholder="e.g. 31.2336"
    />
  </div>
  <div className="rounded-lg border border-sky-100 bg-sky-50 px-3 py-2 text-xs leading-relaxed text-sky-900 lg:col-span-3">
    The customer route map is generated automatically. Add both coordinates only when this stage must mark an exact place; otherwise it is shown as approximate. Customer page views do not call a geocoder or a paid map API.
    {' '}
    <a
      href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(day.location || 'Egypt')}`}
      target="_blank"
      rel="noopener noreferrer"
      className="font-semibold underline underline-offset-2"
    >
      Find the place on OpenStreetMap
    </a>
  </div>
  <div className="space-y-2 lg:col-span-3">
    <label className="text-xs font-medium text-slate-500">Includes <span className="font-normal">(one per line)</span></label>
    <textarea
      value={(day.includes || []).join('\n')}
      onChange={(e) => handleItineraryIncludesChange(i, e.target.value)}
      className={`${textareaBase} resize-none`}
      rows={2}
      placeholder={'Transfer\nGuided Tour\nEntry'}
    />
  </div>
</div>
                                                    <div className="mt-4 text-right">
                                                        <button
                                                            type="button"
                                                            disabled={formData.itinerary.length <= 1}
                                                            onClick={() => removeItineraryItem(i)}
                                                            className="inline-flex items-center gap-2 text-red-600 font-medium px-4 py-2 rounded-lg hover:bg-red-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                                        >
                                                            <XCircle className="w-5 h-5" />
                                                            <span>Remove Step</span>
                                                        </button>
                                                    </div>
                                                </div>
                                            </div>
                                        ))}
                                        <button 
                                            type="button" 
                                            onClick={addItineraryItem} 
                                            className="w-full flex items-center justify-center gap-2 px-4 py-4 text-sm font-semibold text-indigo-600 bg-gradient-to-r from-indigo-50 to-purple-50 border-2 border-dashed border-indigo-300 rounded-xl hover:from-indigo-100 hover:to-purple-100 hover:border-indigo-400 transition-all duration-200"
                                        >
                                            <Plus className="w-4 h-4" /> Add Step
                                        </button>
                                    </div>
                                )}

                                {/* Booking Options Tab */}
                                {activeTab === 'booking' && (
                                    <div className="space-y-6">
                                        <FormLabel icon={Settings}>Booking Options</FormLabel>
                                        <UnpricedOptionsWarning options={formData.bookingOptions} />
                                        
                                        {/* Booking Options Preview */}
                                        {formData.bookingOptions.length > 0 && (
                                            <div className="bg-gradient-to-br from-blue-50 to-indigo-50 p-6 rounded-xl border border-blue-200">
                                                <h4 className="text-lg font-semibold text-slate-800 mb-4 flex items-center gap-2">
                                                    <Eye className="h-5 w-5 text-blue-500" />
                                                    Preview - How customers see booking options
                                                </h4>
                                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                                                    {formData.bookingOptions.map((option: BookingOption, index: number) => (
                                                        <div key={index} className="bg-white p-4 rounded-lg border border-slate-200 hover:border-blue-300 transition-all duration-200">
                                                            <div className="flex items-start justify-between mb-3">
                                                                <div className="flex-1">
                                                                    <h5 className="font-semibold text-slate-900 mb-1">
                                                                        {option.label || `Option ${index + 1}`}
                                                                    </h5>
                                                                    <div className="flex items-center gap-2 text-sm text-slate-500">
                                                                        <Users className="h-4 w-4" />
                                                                        <span>{option.type}</span>
                                                                    </div>
                                                                </div>
                                                                <div className="text-right">
                                                                    <div className="text-lg font-bold text-slate-900">
                                                                        {selectedCurrency.symbol}{Number(option.price || 0).toFixed(2)}
                                                                    </div>
                                                                    <div className="text-xs text-slate-500">
                                                                        {bookingOptionUnitLabel(option.type)}
                                                                    </div>
                                                                </div>
                                                            </div>
                                                            <div className="pt-2 border-t border-slate-100">
                                                                <div className="flex items-center justify-center w-full py-2 bg-indigo-50 text-indigo-600 rounded-lg text-sm font-medium">
                                                                    Select Option
                                                                </div>
                                                            </div>
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        {/* Booking Options Editor */}
                                        <div className="space-y-4">
                                            {formData.bookingOptions.map((option: BookingOption, index: number) => (
                                                <div 
                                                    key={index} 
                                                    className={`bg-white border rounded-xl overflow-hidden transition-all duration-200 ${
                                                        expandedOptionIndex === index ? 'border-indigo-500 shadow-lg' : 'border-slate-200 hover:border-indigo-300'
                                                    }`}
                                                >
                                                    {/* Option Header */}
                                                    <button 
                                                        type="button" 
                                                        aria-expanded={expandedOptionIndex === index}
                                                        onClick={() => toggleBookingOption(index)} 
                                                        className="bg-slate-50 w-full text-left px-6 py-4 border-b border-slate-200 flex items-center justify-between transition-colors hover:bg-slate-100"
                                                    >
                                                        <div className="flex items-center gap-3">
                                                            <div className="flex items-center justify-center w-8 h-8 bg-indigo-100 text-indigo-600 rounded-lg font-bold text-sm">
                                                                {index + 1}
                                                            </div>
                                                            <div>
                                                                <h5 className="font-semibold text-slate-900">
                                                                    {option.label || `Booking Option ${index + 1}`}
                                                                </h5>
                                                                <p className="text-sm text-slate-500">
                                                                    {option.type} - {selectedCurrency.symbol}{Number(option.price || 0).toFixed(2)}
                                                                </p>
                                                            </div>
                                                        </div>
                                                        <ChevronDown className={`h-5 w-5 text-slate-500 transform transition-transform duration-200 ${expandedOptionIndex === index ? 'rotate-180' : ''}`} />
                                                    </button>
                                                    
                                                    {/* Option Configuration */}
                                                    <div className={expandedOptionIndex === index ? 'opacity-100' : 'hidden'}>
                                                        <div className="p-6 space-y-6">
                                                            <div className="flex flex-col gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 p-4 sm:flex-row sm:items-center">
                                                                <div className="min-w-0 flex-1">
                                                                    <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
                                                                        Option ID · RevenuePilot
                                                                    </p>
                                                                    <code className="mt-1 block break-all font-mono text-xs text-slate-700">
                                                                        {option.pricingKey || 'Assigned automatically when this tour is saved'}
                                                                    </code>
                                                                </div>
                                                                {option.pricingKey && (
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => {
                                                                            void navigator.clipboard.writeText(option.pricingKey!);
                                                                            toast.success('Option ID copied');
                                                                        }}
                                                                        className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 transition hover:bg-indigo-100"
                                                                    >
                                                                        <Copy className="h-3.5 w-3.5" />
                                                                        Copy ID
                                                                    </button>
                                                                )}
                                                            </div>
                                                            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                                                                <div className="space-y-2">
                                                                    <label className="block text-sm font-medium text-slate-700">Option Name *</label>
                                                                    <input 
                                                                        value={option.label || ''} 
                                                                        onChange={(e) => handleBookingOptionChange(index, 'label', e.target.value)}
                                                                        className={inputBase}
                                                                        placeholder="e.g., Standard Tour"
                                                                        required
                                                                    />
                                                                </div>

                                                                <div className="space-y-2">
                                                                    <label className="block text-sm font-medium text-slate-700">Pricing Type *</label>
                                                                    <div className="relative">
                                                                        <Users className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                                        <select 
                                                                            value={option.type || 'Per Person'} 
                                                                            onChange={(e) => handleBookingOptionChange(index, 'type', e.target.value)}
                                                                            className={`${inputBase} pl-10 appearance-none cursor-pointer`}
                                                                        >
                                                                            <option value="Per Person">Per Person</option>
                                                                            <option value="Per Group">Per Group</option>
                                                                            <option value="Per Couple">Per Couple</option>
                                                                            <option value="Per Family">Per Family</option>
                                                                        </select>
                                                                        <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-5 h-5 text-slate-400 pointer-events-none" />
                                                                    </div>
                                                                </div>

                                                                <div className="space-y-2">
                                                                    <label className="block text-sm font-medium text-slate-700">Duration (optional)</label>
                                                                    <input
                                                                        type="text"
                                                                        maxLength={50}
                                                                        value={option.duration || ''}
                                                                        onChange={(e) => handleBookingOptionChange(index, 'duration', e.target.value)}
                                                                        className={inputBase}
                                                                        placeholder="e.g. 8 hours"
                                                                    />
                                                                    <p className="text-xs text-slate-500">Shown on this option at checkout. Leave blank to show nothing.</p>
                                                                </div>

                                                                <div className="space-y-2">
                                                                    <label className="block text-sm font-medium text-slate-700">
                                                                        Minimum Capacity{minCapacityRequired(option.type) ? ' *' : ''}
                                                                    </label>
                                                                    <input
                                                                        type="number"
                                                                        min="1"
                                                                        max="100"
                                                                        step="1"
                                                                        value={option.minCapacity ?? ''}
                                                                        onChange={(e) => handleBookingOptionChange(index, 'minCapacity', e.target.value === '' ? '' : parseInt(e.target.value, 10) || '')}
                                                                        className={inputBase}
                                                                        placeholder={isUnitPricedType(option.type) ? 'Required for this pricing type' : '1'}
                                                                    />
                                                                    <p className="text-xs text-slate-500">
                                                                        {isUnitPricedType(option.type)
                                                                            ? `Participants one ${String(option.type).replace(/^Per /i, '').toLowerCase()} covers — also the minimum to book. Larger groups are charged in whole ${String(option.type).replace(/^Per /i, '').toLowerCase()}s, rounded up.`
                                                                            : 'Fewest participants who can book this option. Leave at 1 for no minimum.'}
                                                                    </p>
                                                                </div>

                                                                <div className="space-y-2">
                                                                    <label className="block text-sm font-medium text-slate-700">Maximum Capacity</label>
                                                                    <input
                                                                        type="number"
                                                                        min="1"
                                                                        max="1000"
                                                                        step="1"
                                                                        value={option.maxCapacity ?? ''}
                                                                        onChange={(e) => handleBookingOptionChange(index, 'maxCapacity', e.target.value === '' ? '' : parseInt(e.target.value, 10) || '')}
                                                                        className={inputBase}
                                                                        placeholder="No limit"
                                                                    />
                                                                    <p className="text-xs text-slate-500">Optional — most participants one booking of this option may include.</p>
                                                                </div>

                                                                <div className="space-y-2">
                                                                    <label className="block text-sm font-medium text-slate-700">Price ({selectedCurrency.symbol}) *</label>
                                                                    <div className="relative">
                                                                        <CurrencyIcon className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-slate-400" />
                                                                        <input 
                                                                            type="number" 
                                                                            step="0.01"
                                                                            value={option.price || ''} 
                                                                            onChange={(e) => handleBookingOptionChange(index, 'price', parseFloat(e.target.value) || 0)}
                                                                            className={`${inputBase} pl-10`}
                                                                            placeholder="0.00"
                                                                            min="0"
                                                                            required
                                                                        />
                                                                    </div>
                                                                </div>

                                                                <div className="space-y-2">
                                                                    <label className="block text-sm font-medium text-slate-700">Child price ({selectedCurrency.symbol})</label>
                                                                    <input
                                                                        type="number"
                                                                        step="0.01"
                                                                        min="0"
                                                                        value={option.guestPrices?.child ?? ''}
                                                                        onChange={(event) => handleBookingOptionChange(index, 'guestPrices', {
                                                                            child: event.target.value,
                                                                            infant: option.guestPrices?.infant ?? '',
                                                                        })}
                                                                        className={inputBase}
                                                                        placeholder="Required for RevenuePilot"
                                                                    />
                                                                </div>

                                                                <div className="space-y-2">
                                                                    <label className="block text-sm font-medium text-slate-700">Infant price ({selectedCurrency.symbol})</label>
                                                                    <input
                                                                        type="number"
                                                                        step="0.01"
                                                                        min="0"
                                                                        value={option.guestPrices?.infant ?? ''}
                                                                        onChange={(event) => handleBookingOptionChange(index, 'guestPrices', {
                                                                            child: option.guestPrices?.child ?? '',
                                                                            infant: event.target.value,
                                                                        })}
                                                                        className={inputBase}
                                                                        placeholder="Required for RevenuePilot"
                                                                    />
                                                                </div>
                                                            </div>

                                                            <p className="text-xs text-slate-500">
                                                                Adult follows the option price. Enter both guest prices to certify this option for dynamic pricing.
                                                            </p>

                                                            <label className="flex items-center gap-2 pt-1 cursor-pointer">
                                                                <input
                                                                    type="checkbox"
                                                                    checked={Boolean(option.applyTourDiscount)}
                                                                    onChange={(e) => handleBookingOptionChange(index, 'applyTourDiscount', e.target.checked)}
                                                                    className="w-4 h-4 text-indigo-600 border-slate-300 rounded focus:ring-indigo-500"
                                                                />
                                                                <span className="text-sm text-slate-700">
                                                                    Apply tour discount
                                                                    {formData.discountPercent ? ` (${formData.discountPercent}% off)` : ''}
                                                                </span>
                                                            </label>

                                                            <div className="space-y-2">
                                                                <label className="block text-sm font-medium text-slate-700">Description</label>
                                                                <textarea
                                                                    value={option.description || ''}
                                                                    onChange={(e) => handleBookingOptionChange(index, 'description', e.target.value)}
                                                                    rows={3}
                                                                    className={textareaBase}
                                                                    placeholder="Describe what's included in this option..."
                                                                />
                                                            </div>

                                                            <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
                                                                <div>
                                                                    <h6 className="text-sm font-semibold text-slate-800">Available time slots</h6>
                                                                    <p className="text-xs text-slate-500">
                                                                        Choose the universal slots this option uses. Leave the price blank to inherit this option&apos;s base price.
                                                                    </p>
                                                                </div>
                                                                {(formData.availability?.slots || []).length === 0 ? (
                                                                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                                                                        Add at least one time slot under Pricing &amp; Details first.
                                                                    </p>
                                                                ) : (
                                                                    <div className="space-y-2">
                                                                        {(formData.availability?.slots || []).map((slot) => {
                                                                            const selectedSlot = (option.timeSlots || []).find((entry) => entry.time === slot.time);
                                                                            const isSelected = Boolean(selectedSlot);
                                                                            return (
                                                                                <div key={slot.time} className="grid grid-cols-[auto_1fr] items-center gap-3 rounded-lg border border-slate-200 bg-white p-3 sm:grid-cols-[auto_minmax(0,1fr)_repeat(3,minmax(8rem,0.7fr))]">
                                                                                    <input
                                                                                        type="checkbox"
                                                                                        checked={isSelected}
                                                                                        onChange={() => handleBookingOptionSlotToggle(index, slot)}
                                                                                        aria-label={`Use ${slot.time} for ${option.label || `option ${index + 1}`}`}
                                                                                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                                                                                    />
                                                                                    <div className="min-w-0">
                                                                                        <p className="font-semibold text-slate-800">{slot.time}</p>
                                                                                        <p className="text-xs text-slate-500">Capacity {slot.capacity}</p>
                                                                                    </div>
                                                                                    <div className="col-span-2 sm:col-span-1">
                                                                                        <label className="mb-1 block text-xs font-medium text-slate-500" htmlFor={`option-${index}-slot-${slot.time}-price`}>{isUnitPricedType(option.type) ? `Price per ${String(option.type).replace(/^per\s+/i, '').toLowerCase()}` : 'Adult'}</label>
                                                                                        <input
                                                                                            id={`option-${index}-slot-${slot.time}-price`}
                                                                                            type="number"
                                                                                            min="0"
                                                                                            step="0.01"
                                                                                            disabled={!isSelected}
                                                                                            value={selectedSlot?.price ?? ''}
                                                                                            onChange={(event) => handleBookingOptionSlotPrice(index, slot.time, event.target.value)}
                                                                                            className={`${inputBase} disabled:cursor-not-allowed disabled:bg-slate-100`}
                                                                                            placeholder={`Use ${selectedCurrency.symbol}${option.price || 0}`}
                                                                                        />
                                                                                    </div>
                                                                                    {/* A couple, family or group is charged as one unit, so per-guest
                                                                                        slot prices never apply to it (#1791). */}
                                                                                    {!isUnitPricedType(option.type) && (['child', 'infant'] as const).map((guest) => (
                                                                                        <div key={guest} className="col-span-2 sm:col-span-1">
                                                                                            <label className="mb-1 block text-xs font-medium capitalize text-slate-500" htmlFor={`option-${index}-slot-${slot.time}-${guest}`}>{guest}</label>
                                                                                            <input
                                                                                                id={`option-${index}-slot-${slot.time}-${guest}`}
                                                                                                type="number"
                                                                                                min="0"
                                                                                                step="0.01"
                                                                                                disabled={!isSelected}
                                                                                                value={selectedSlot?.guestPrices?.[guest] ?? ''}
                                                                                                onChange={(event) => handleBookingOptionSlotGuestPrice(index, slot.time, guest, event.target.value)}
                                                                                                className={`${inputBase} disabled:cursor-not-allowed disabled:bg-slate-100`}
                                                                                                placeholder={`Use ${guest} base`}
                                                                                            />
                                                                                        </div>
                                                                                    ))}
                                                                                </div>
                                                                            );
                                                                        })}
                                                                    </div>
                                                                )}
                                                            </div>
                                                        </div>
                                                    </div>
                                                    
                                                    <div className={`p-4 border-t border-slate-200 flex items-center justify-between ${expandedOptionIndex !== index ? 'hidden' : ''}`}>
                                                        <button
                                                            type="button"
                                                            onClick={() => saveIndividualBookingOption(index)}
                                                            className="inline-flex items-center gap-2 text-indigo-600 font-medium px-4 py-2 rounded-lg hover:bg-indigo-50 transition-colors"
                                                        >
                                                            <Check className="h-5 w-5" />
                                                            <span>Save Option</span>
                                                        </button>
                                                        
                                                        <button
                                                            type="button"
                                                            disabled={formData.bookingOptions.length <= 1}
                                                            onClick={() => removeBookingOption(index)}
                                                            className="inline-flex items-center gap-2 text-red-600 font-medium px-4 py-2 rounded-lg hover:bg-red-50 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                                                        >
                                                            <XCircle className="h-5 w-5" />
                                                            <span>Remove Option</span>
                                                        </button>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>

                                        <button 
                                            type="button" 
                                            onClick={addBookingOption} 
                                            className="w-full flex items-center justify-center gap-3 px-6 py-4 text-sm font-semibold text-indigo-600 bg-gradient-to-r from-indigo-50 to-purple-50 border-2 border-dashed border-indigo-300 rounded-xl hover:from-indigo-100 hover:to-purple-100 hover:border-indigo-400 transition-all duration-200"
                                        >
                                            <Plus className="h-5 w-5" /> 
                                            Add Booking Option
                                        </button>
                                    </div>
                                )}

                                {/* Add-ons Tab */}
                                {activeTab === 'addons' && (
                                    <div className="space-y-6">
                                        <div className="flex flex-wrap items-start justify-between gap-3">
                                            <div>
                                                <FormLabel icon={Zap}>Tour Add-on Groups</FormLabel>
                                                <p className="mt-1 text-sm text-slate-500">Show the right optional extras for all or selected booking options.</p>
                                            </div>
                                            <button type="button" onClick={() => addAddOn()} className="inline-flex items-center gap-2 rounded-xl bg-green-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-green-700">
                                                <Plus className="h-4 w-4" /> Create add-on group
                                            </button>
                                        </div>

                                        {addOnGroups.map((group, groupIndex) => {
                                            const expanded = expandedAddOnGroupKey === group.key;
                                            const appliesToAll = group.bookingOptionKeys.length === 0;
                                            return (
                                                <section key={group.key} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                                                    <div className="flex items-center gap-3 bg-slate-50 px-5 py-4">
                                                        <button type="button" onClick={() => setExpandedAddOnGroupKey(expanded ? null : group.key)} className="flex min-w-0 flex-1 items-center gap-3 text-left" aria-expanded={expanded}>
                                                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-green-100 font-bold text-green-700">{groupIndex + 1}</span>
                                                            <span className="min-w-0">
                                                                <span className="block truncate font-semibold text-slate-900">{group.title.trim() || `Add-on Group ${groupIndex + 1}`}</span>
                                                                <span className="block text-xs text-slate-500">{group.entries.length} add-on{group.entries.length === 1 ? '' : 's'} · {appliesToAll ? 'All booking options' : `${group.bookingOptionKeys.length} selected option${group.bookingOptionKeys.length === 1 ? '' : 's'}`}</span>
                                                            </span>
                                                            <ChevronDown className={`ml-auto h-5 w-5 text-slate-500 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                                                        </button>
                                                        <button type="button" onClick={() => removeAddOnGroup(group.key)} className="rounded-lg p-2 text-red-500 hover:bg-red-50" aria-label={`Remove ${group.title || `Add-on Group ${groupIndex + 1}`}`}><XCircle className="h-5 w-5" /></button>
                                                    </div>

                                                    {expanded && (
                                                        <div className="space-y-5 border-t border-slate-200 p-5">
                                                            <div className="grid gap-5 lg:grid-cols-2">
                                                                <div className="space-y-2">
                                                                    <label className="block text-sm font-medium text-slate-700">Group title <span className="font-normal text-slate-400">(optional)</span></label>
                                                                    <input value={group.title} onChange={(event) => updateAddOnGroup(group.key, { groupTitle: event.target.value })} className={inputBase} placeholder={`Add-on Group ${groupIndex + 1}`} />
                                                                </div>
                                                                <fieldset className="space-y-3">
                                                                    <legend className="text-sm font-medium text-slate-700">Available with</legend>
                                                                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-4">
                                                                        <input type="radio" checked={appliesToAll} onChange={() => updateAddOnGroup(group.key, { bookingOptionKeys: [] })} />
                                                                        <span className="text-sm font-medium text-slate-700">All booking options</span>
                                                                    </label>
                                                                    <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-slate-200 px-4">
                                                                        <input type="radio" checked={!appliesToAll} onChange={() => updateAddOnGroup(group.key, { bookingOptionKeys: [formData.bookingOptions[0]?.pricingKey || formData.bookingOptions[0]?.clientKey || ''].filter(Boolean) })} />
                                                                        <span className="text-sm font-medium text-slate-700">Selected booking options</span>
                                                                    </label>
                                                                    {!appliesToAll && (
                                                                        <div className="grid gap-2 sm:grid-cols-2">
                                                                            {formData.bookingOptions.map((option, optionIndex) => {
                                                                                const key = option.pricingKey || option.clientKey || '';
                                                                                const checked = Boolean(key && group.bookingOptionKeys.includes(key));
                                                                                return <label key={key || optionIndex} className="flex cursor-pointer items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm text-slate-700"><input type="checkbox" checked={checked} onChange={(event) => updateAddOnGroup(group.key, { bookingOptionKeys: event.target.checked ? [...group.bookingOptionKeys, key] : group.bookingOptionKeys.filter((value) => value !== key) })} /> {option.label.trim() || `Booking option ${optionIndex + 1}`}</label>;
                                                                            })}
                                                                        </div>
                                                                    )}
                                                                </fieldset>
                                                            </div>

                                                            {group.entries.map(({ addOn, index }, addOnIndex) => (
                                                                <div key={addOn._id || `${group.key}-${index}`} className="rounded-xl border border-slate-200 p-5">
                                                                    <div className="mb-4 flex items-center justify-between"><h5 className="font-semibold text-slate-900">Add-on {addOnIndex + 1}</h5><button type="button" onClick={() => removeAddOn(index)} className="rounded-lg p-2 text-red-500 hover:bg-red-50" aria-label={`Remove add-on ${addOnIndex + 1}`}><XCircle className="h-5 w-5" /></button></div>
                                                                    <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
                                                                        <label className="space-y-2 text-sm font-medium text-slate-700">Add-on name *<input value={addOn.name || ''} onChange={(event) => handleAddOnChange(index, 'name', event.target.value)} className={inputBase} required /></label>
                                                                        <label className="space-y-2 text-sm font-medium text-slate-700">Price ({selectedCurrency.symbol}) *<input type="number" min="0" step="0.01" value={addOn.price || ''} onChange={(event) => handleAddOnChange(index, 'price', Number(event.target.value) || 0)} className={inputBase} required /></label>
                                                                        <label className="space-y-2 text-sm font-medium text-slate-700">Pricing method *<select value={addOn.pricingMethod || 'per_unit'} onChange={(event) => handleAddOnChange(index, 'pricingMethod', event.target.value)} className={inputBase}><option value="per_unit">Per unit</option><option value="per_person">Per person</option></select></label>
                                                                        <label className="space-y-2 text-sm font-medium text-slate-700">Category<select value={addOn.category || 'Experience'} onChange={(event) => handleAddOnChange(index, 'category', event.target.value)} className={inputBase}><option value="Experience">Experience</option><option value="Photography">Photography</option><option value="Transport">Transport</option><option value="Food">Food &amp; Drink</option></select></label>
                                                                    </div>
                                                                    <label className="mt-5 block space-y-2 text-sm font-medium text-slate-700">Description <span className="font-normal text-slate-400">(optional)</span><textarea value={addOn.description || ''} onChange={(event) => handleAddOnChange(index, 'description', event.target.value)} className={textareaBase} rows={3} placeholder="Describe what this add-on includes..." /></label>
                                                                </div>
                                                            ))}

                                                            <button type="button" onClick={() => addAddOn(group.key)} className="inline-flex items-center gap-2 rounded-xl border border-dashed border-green-300 px-4 py-2.5 text-sm font-semibold text-green-700 hover:bg-green-50"><Plus className="h-4 w-4" /> Add another add-on</button>
                                                        </div>
                                                    )}
                                                </section>
                                            );
                                        })}

                                        {addOnGroups.length === 0 && (
                                            <div className="rounded-2xl border-2 border-dashed border-slate-200 py-10 text-center text-slate-500"><Zap className="mx-auto mb-3 h-10 w-10 text-slate-300" /><p>Create a group to configure optional extras.</p></div>
                                        )}
                                    </div>
                                )}

                                {/* Settings Tab */}
                                {activeTab === 'settings' && (
                                    <div className="space-y-6">
                                        <FormLabel icon={Settings}>Tour Settings</FormLabel>
                                        
                                        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                                            <div className="space-y-4">
                                                <div className="flex items-center gap-3 p-4 bg-gradient-to-r from-yellow-50 to-amber-50 border border-yellow-200 rounded-xl">
                                                    <input
                                                        type="checkbox"
                                                        id="isFeatured"
                                                        name="isFeatured"
                                                        checked={formData.isFeatured}
                                                        onChange={handleChange}
                                                        className="w-5 h-5 text-yellow-600 bg-gray-100 border-gray-300 rounded focus:ring-yellow-500"
                                                    />
                                                    <div className="flex items-center gap-2">
                                                        <Star className="h-5 w-5 text-yellow-500" />
                                                        <div>
                                                            <label htmlFor="isFeatured" className="text-sm font-semibold text-slate-700">Featured Tour</label>
                                                            <p className="text-xs text-slate-500">Show this tour in homepage featured carousel</p>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>

                                            <div className="space-y-4">
                                                <div className="flex items-center gap-3 p-4 bg-gradient-to-r from-green-50 to-emerald-50 border border-green-200 rounded-xl">
                                                    <input
                                                        type="checkbox"
                                                        id="isPublished"
                                                        name="isPublished"
                                                        checked={formData.isPublished}
                                                        onChange={handleChange}
                                                        className="w-5 h-5 text-green-600 bg-gray-100 border-gray-300 rounded focus:ring-green-500"
                                                    />
                                                    <div className="flex items-center gap-2">
                                                        {formData.isPublished ? (
                                                            <Eye className="h-5 w-5 text-green-500" />
                                                        ) : (
                                                            <Eye className="h-5 w-5 text-red-500" />
                                                        )}
                                                        <div>
                                                            <label htmlFor="isPublished" className="text-sm font-semibold text-slate-700">Published</label>
                                                            <p className="text-xs text-slate-500">Make this tour visible to customers</p>
                                                        </div>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Tour Status Summary */}
                                        <div className="bg-gradient-to-br from-slate-50 to-slate-100 p-6 rounded-xl border border-slate-200">
                                            <h4 className="text-lg font-semibold text-slate-800 mb-4 flex items-center gap-2">
                                                <Info className="h-5 w-5 text-slate-500" />
                                                Tour Summary
                                            </h4>
                                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm">
                                                <div className="flex items-center gap-2">
                                                    <Calendar className="h-4 w-4 text-indigo-500" />
                                                    <span className="text-slate-600">Duration:</span>
                                                    <span className="font-medium text-slate-900">{formData.duration || 'Not set'}</span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <CurrencyIcon className="h-4 w-4 text-green-500" />
                                                    <span className="text-slate-600">Price:</span>
                                                    <span className="font-medium text-slate-900">
                                                        {selectedCurrency.symbol}{formData.discountPrice || '0.00'}
                                                    </span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <Users className="h-4 w-4 text-blue-500" />
                                                    <span className="text-slate-600">Max Group:</span>
                                                    <span className="font-medium text-slate-900">{formData.maxGroupSize || 10}</span>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    <Camera className="h-4 w-4 text-purple-500" />
                                                    <span className="text-slate-600">Images:</span>
                                                    <span className="font-medium text-slate-900">
                                                        {(formData.image ? 1 : 0) + (formData.images?.length || 0)}
                                                    </span>
                                                </div>
                                            </div>
                                        </div>

                                        {/* Validation Status */}
                                        <div className="space-y-3">
                                            <h5 className="text-sm font-semibold text-slate-700 flex items-center gap-2">
                                                <HelpCircle className="h-4 w-4 text-indigo-500" />
                                                Form Validation
                                            </h5>
                                            <div className="space-y-2">
                                                {[
                                                    { field: 'title', label: 'Title', value: formData.title },
                                                    { field: 'description', label: 'Description', value: formData.description },
                                                    { field: 'duration', label: 'Duration', value: formData.duration },
                                                    { field: 'discountPrice', label: 'Price', value: formData.discountPrice },
                                                    { field: 'destination', label: 'Destination', value: formData.destination },
                                                    { field: 'category', label: 'Category', value: formData.category?.length },
                                                ].map((item) => (
                                                    <div key={item.field} className="flex items-center gap-2 text-sm">
                                                        {item.value ? (
                                                            <Check className="h-4 w-4 text-green-500" />
                                                        ) : (
                                                            <X className="h-4 w-4 text-red-500" />
                                                        )}
                                                        <span className={`${item.value ? 'text-slate-600' : 'text-red-600'}`}>
                                                            {item.label} {item.value ? '✓' : '(required)'}
                                                        </span>
                                                    </div>
                                                ))}
                                            </div>
                                    </div>
                                    </div>
                                )}

                                {/* Translations Tab */}
                                {activeTab === 'translations' && (
                                    <div className="space-y-6">
                                        <TourTranslationHelp isDraft={!tourToEdit?._id} />
                                        <TranslationEditor
                                            fields={tourTranslationFields}
                                            value={formData.translations}
                                            onChange={(translations) => setFormData(prev => ({ ...prev, translations }))}
                                            onAutoTranslated={(locale, bucket) => { loadedTranslations.current = { ...loadedTranslations.current, [locale]: bucket }; }}
                                            modelType="tour"
                                            entityId={tourToEdit?._id as string}
                                            sourceDraft={{
                                                ...formData,
                                                imageMetadata: ensureImageMetadata(
                                                    formData.imageMetadata,
                                                    [formData.image, ...formData.images].filter(Boolean),
                                                ),
                                            }}
                                        />
                                        <TourStructuredTranslationEditor
                                            value={formData.translations}
                                            onChange={(translations) => setFormData(prev => ({ ...prev, translations }))}
                                            itinerary={formData.itinerary}
                                            faqs={formData.faqs}
                                            bookingOptions={formData.bookingOptions}
                                            addOns={formData.addOns}
                                            imageMetadata={ensureImageMetadata(
                                                formData.imageMetadata,
                                                [formData.image, ...formData.images].filter(Boolean),
                                            )}
                                        />
                                    </div>
                                )}

                                {/* SEO Tab */}
                                {activeTab === 'seo' && (
                                    <div className="space-y-6">
                                        <FormLabel icon={Globe}>SEO Settings</FormLabel>
                                        <div className="space-y-3">
                                            <FormLabel icon={Tag}>Meta Title</FormLabel>
                                            <input 
                                                name="metaTitle" 
                                                value={formData.metaTitle} 
                                                onChange={handleChange} 
                                                className={inputBase} 
                                                placeholder="e.g., Unforgettable Amsterdam Canal Cruise | Book Now" 
                                            />
                                            <SmallHint>The meta title is crucial for SEO and appears in browser tabs and search results.</SmallHint>
                                        </div>
                                        <div className="space-y-3">
                                            <FormLabel icon={FileText}>Meta Description</FormLabel>
                                            <textarea 
                                                name="metaDescription" 
                                                value={formData.metaDescription} 
                                                onChange={handleChange} 
                                                rows={3} 
                                                className={textareaBase} 
                                                placeholder="Briefly describe your tour for search engines." 
                                            />
                                            <SmallHint>A well-written meta description can significantly improve click-through rates from search results.</SmallHint>
                                        </div>
                                        <div className="space-y-3">
                                            <FormLabel icon={Tag}>Keywords (comma separated)</FormLabel>
                                            <input 
                                                name="keywords" 
                                                value={formData.keywords} 
                                                onChange={handleChange} 
                                                className={inputBase} 
                                                placeholder="e.g., amsterdam, canal cruise, sightseeing" 
                                            />
                                            <SmallHint>Keywords help search engines understand what your tour is about.</SmallHint>
                                        </div>
                                    </div>
                                )}
                            </div>
                        </form>

                        {/* Panel Footer */}
                        <div className="p-8 border-t border-slate-200 bg-gradient-to-r from-slate-50 to-white">
                            {activeTab !== 'booking' && (
                                <UnpricedOptionsWarning options={formData.bookingOptions} className="mb-4" />
                            )}
                            <div className="flex items-center gap-4">
                                <button
                                    type="button"
                                    onClick={() => setIsPanelOpen(false)}
                                    className="flex-1 px-6 py-3 text-slate-700 font-semibold border border-slate-300 rounded-xl hover:bg-slate-50 transition-all duration-200"
                                >
                                    Cancel
                                </button>
                                <button 
                                    type="submit" 
                                    onClick={handleSubmit} 
                                    disabled={
                                        isSubmitting || 
                                        isUploading || 
                                        (!isCutoffOnlyChange && (!formData.title?.trim() ||
                                        !formData.description?.trim() ||
                                        !formData.duration?.trim() ||
                                        !formData.discountPrice ||
                                        !formData.destination ||
                                        !formData.category?.length))
                                    }
                                    className="flex-1 inline-flex justify-center items-center gap-3 px-6 py-3 text-white font-bold bg-gradient-to-r from-indigo-600 to-purple-600 rounded-xl hover:from-indigo-700 hover:to-purple-700 transition-all duration-200 shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transform hover:scale-105 active:scale-95 disabled:transform-none"
                                >
                                    {isSubmitting ? (
                                        <>
                                            <Loader2 className="h-5 w-5 animate-spin" />
                                            <span>Saving...</span>
                                        </>
                                    ) : (
                                        <>
                                            <Check className="h-5 w-5" />
                                            <span>{tourToEdit ? 'Update Tour' : 'Create Tour'}</span>
                                        </>
                                    )}
                                </button>
                            </div>
                            
                            {/* Validation Message */}
                            {(!formData.title?.trim() || !formData.description?.trim() || !formData.duration?.trim() || !formData.discountPrice || !formData.destination || !formData.category?.length) && (
                                <div className="flex items-start gap-2 mt-4 p-3 bg-amber-50 border border-amber-200 rounded-xl">
                                    <HelpCircle className="h-4 w-4 text-amber-600 mt-0.5 flex-shrink-0" />
                                    <div>
                                        <p className="text-xs text-amber-700 font-medium">Missing required fields:</p>
                                        <p className="text-xs text-amber-600 mt-1">
                                            Please fill in all required fields marked with (*) before saving.
                                        </p>
                                    </div>
                                </div>
                            )}

                            {/* Save Progress Indicator */}
                            {tourToEdit && (
                                <div className="mt-4 text-center text-xs text-slate-500">

                                    Changes are automatically saved when you click &quot;Update Tour&quot;
                                </div>
                            )}
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
        </div>
    );
}
