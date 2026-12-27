'use client';

import React, { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { bookingDay } from '@/lib/i18n/accountFormat';
import { useAuth } from '@/contexts/AuthContext';
import { User, Mail, Calendar, Lock, Save, Loader2, AlertCircle, CheckCircle, MapPin, FileText } from 'lucide-react';
import Image from 'next/image';

interface ProfileFormData {
  firstName: string;
  lastName: string;
  email: string;
  bio?: string;
  location?: string;
}

interface PasswordFormData {
  currentPassword: string;
  newPassword: string;
  confirmPassword: string;
}

const ProfileForm = () => {
  const { user, token } = useAuth();
  const t = useTranslations('account.profile');
  const locale = useLocale();
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [formData, setFormData] = useState<ProfileFormData>({
    firstName: user?.firstName || '',
    lastName: user?.lastName || '',
    email: user?.email || '',
  });

  // Location and bio are not part of the session, so read them first: saving a
  // form that opened empty would wipe what the customer wrote before.
  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    void fetch('/api/user/profile', { headers: { 'Authorization': `Bearer ${token}` }, signal: controller.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((result) => {
        if (!result?.data) return;
        setFormData((previous) => ({
          ...previous,
          bio: previous.bio ?? result.data.bio ?? '',
          location: previous.location ?? result.data.location ?? '',
        }));
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [token]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (message) setMessage(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;

    setIsLoading(true);
    setMessage(null);

    try {
      const response = await fetch('/api/user/profile', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify(formData)
      });

      const data = await response.json();

      if (response.ok) {
        setMessage({ type: 'success', text: t('saved') });
      } else {
        setMessage({ type: 'error', text: (locale === 'en' && data.error) || t('saveFailed') });
      }
    } catch {
      setMessage({ type: 'error', text: t('networkError') });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form method="post" onSubmit={handleSubmit} className="space-y-6">
      {message && (
        <div className={`flex items-center gap-3 p-4 rounded-lg ${
          message.type === 'success' 
            ? 'bg-green-50 border border-green-200 text-green-800' 
            : 'bg-red-50 border border-red-200 text-red-800'
        }`}>
          {message.type === 'success' ? (
            <CheckCircle size={20} className="flex-shrink-0" />
          ) : (
            <AlertCircle size={20} className="flex-shrink-0" />
          )}
          <span className="text-sm font-medium">{message.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-2">
            {t('firstName')}
          </label>
          <input
            type="text"
            name="firstName"
            value={formData.firstName}
            onChange={handleInputChange}
            className="w-full px-4 py-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-colors"
            required
          />
        </div>
        <div>
          <label className="block text-sm font-medium text-slate-700 mb-2">
            {t('lastName')}
          </label>
          <input
            type="text"
            name="lastName"
            value={formData.lastName}
            onChange={handleInputChange}
            className="w-full px-4 py-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-colors"
            required
          />
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-2">
          {t('email')}
        </label>
        <input
          type="email"
          name="email"
          value={formData.email}
          onChange={handleInputChange}
          disabled
          className="w-full px-4 py-3 border border-slate-200 rounded-lg bg-slate-50 text-slate-500 cursor-not-allowed"
        />
        <p className="text-xs text-slate-500 mt-1">{t('emailHint')}</p>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-2">
          <MapPin size={16} className="inline me-1" />
          {t('location')}
        </label>
        <input
          type="text"
          name="location"
          maxLength={100}
          value={formData.location ?? ''}
          onChange={handleInputChange}
          placeholder={t('locationPlaceholder')}
          className="w-full px-4 py-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-colors"
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-2">
          <FileText size={16} className="inline me-1" />
          {t('bio')}
        </label>
        <textarea
          name="bio"
          maxLength={500}
          value={formData.bio ?? ''}
          onChange={handleInputChange}
          rows={4}
          placeholder={t('bioPlaceholder')}
          className="w-full px-4 py-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-colors resize-none"
        />
      </div>

      <button
        type="submit"
        disabled={isLoading}
        className="inline-flex items-center gap-2 bg-red-600 text-white px-6 py-3 rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium"
      >
        {isLoading ? (
          <>
            <Loader2 size={20} className="animate-spin" />
            {t('saving')}
          </>
        ) : (
          <>
            <Save size={20} />
            {t('save')}
          </>
        )}
      </button>
    </form>
  );
};

const ChangePasswordForm = () => {
  const { token } = useAuth();
  const t = useTranslations('account.profile');
  const locale = useLocale();
  const [isLoading, setIsLoading] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [formData, setFormData] = useState<PasswordFormData>({
    currentPassword: '',
    newPassword: '',
    confirmPassword: ''
  });

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({ ...prev, [name]: value }));
    if (message) setMessage(null);
  };

  const validatePassword = () => {
    if (formData.newPassword.length < 8) {
      setMessage({ type: 'error', text: t('passwordShort') });
      return false;
    }
    if (formData.newPassword !== formData.confirmPassword) {
      setMessage({ type: 'error', text: t('passwordMismatch') });
      return false;
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token || !validatePassword()) return;

    setIsLoading(true);
    setMessage(null);

    try {
      const response = await fetch('/api/user/change-password', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`
        },
        body: JSON.stringify({
          currentPassword: formData.currentPassword,
          newPassword: formData.newPassword
        })
      });

      const data = await response.json();

      if (response.ok) {
        setMessage({ type: 'success', text: t('passwordSaved') });
        setFormData({ currentPassword: '', newPassword: '', confirmPassword: '' });
      } else {
        setMessage({ type: 'error', text: (locale === 'en' && data.error) || t('passwordFailed') });
      }
    } catch {
      setMessage({ type: 'error', text: t('networkError') });
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <form method="post" onSubmit={handleSubmit} className="space-y-6">
      {message && (
        <div className={`flex items-center gap-3 p-4 rounded-lg ${
          message.type === 'success' 
            ? 'bg-green-50 border border-green-200 text-green-800' 
            : 'bg-red-50 border border-red-200 text-red-800'
        }`}>
          {message.type === 'success' ? (
            <CheckCircle size={20} className="flex-shrink-0" />
          ) : (
            <AlertCircle size={20} className="flex-shrink-0" />
          )}
          <span className="text-sm font-medium">{message.text}</span>
        </div>
      )}

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-2">
          {t('currentPassword')}
        </label>
        <input
          type="password"
          name="currentPassword"
          value={formData.currentPassword}
          onChange={handleInputChange}
          className="w-full px-4 py-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-colors"
          required
        />
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-2">
          {t('newPassword')}
        </label>
        <input
          type="password"
          name="newPassword"
          value={formData.newPassword}
          onChange={handleInputChange}
          className="w-full px-4 py-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-colors"
          required
        />
        <p className="text-xs text-slate-500 mt-1">{t('passwordRule')}</p>
      </div>

      <div>
        <label className="block text-sm font-medium text-slate-700 mb-2">
          {t('confirmPassword')}
        </label>
        <input
          type="password"
          name="confirmPassword"
          value={formData.confirmPassword}
          onChange={handleInputChange}
          className="w-full px-4 py-3 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-500 focus:border-red-500 transition-colors"
          required
        />
      </div>

      <button
        type="submit"
        disabled={isLoading}
        className="inline-flex items-center gap-2 bg-red-600 text-white px-6 py-3 rounded-lg hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors font-medium"
      >
        {isLoading ? (
          <>
            <Loader2 size={20} className="animate-spin" />
            {t('changing')}
          </>
        ) : (
          <>
            <Lock size={20} />
            {t('password')}
          </>
        )}
      </button>
    </form>
  );
};

export default function ProfilePage() {
  const { user } = useAuth();
  const t = useTranslations('account.profile');
  const account = useTranslations('account');
  const locale = useLocale();
  const joined = bookingDay(user?.createdAt, locale, { month: 'long', year: 'numeric' });
  const fullName = user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(' ') || account('traveler');
  const [activeTab, setActiveTab] = useState<'profile' | 'password'>('profile');

  return (
    <div className="space-y-8">
      {/* Profile Header */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-100 p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row items-center sm:items-center gap-4 sm:gap-6 text-center sm:text-start">
          <div className="relative w-20 h-20 flex-shrink-0">
            {user?.picture || user?.photoURL ? (
              <Image
                src={user.picture || user.photoURL || ''}
                alt={fullName}
                fill
                className="object-cover rounded-full border-2 border-slate-100"
              />
            ) : (
              <div className="w-20 h-20 bg-gradient-to-br from-red-500 to-red-600 rounded-full flex items-center justify-center border-2 border-slate-100">
                <span className="text-white text-3xl font-bold uppercase">
                  {fullName[0]}
                </span>
              </div>
            )}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 mb-1 break-words">
              {fullName}
            </h1>
            <div className="flex items-center justify-center sm:justify-start gap-2 text-slate-600 mb-1 text-sm sm:text-base">
              <Mail size={16} className="flex-shrink-0" />
              <span className="min-w-0 [overflow-wrap:anywhere]">{user?.email}</span>
            </div>
            {joined && (
              <div className="flex items-center justify-center sm:justify-start gap-2 text-slate-600 text-sm sm:text-base">
                <Calendar size={16} className="flex-shrink-0" />
                <span>{t('memberSince', { date: joined })}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tab Navigation */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-100">
        <div className="border-b border-slate-100">
          <nav className="flex px-4 sm:px-6">
            <button
              onClick={() => setActiveTab('profile')}
              className={`flex-1 sm:flex-none py-3 sm:py-4 px-2 sm:px-4 border-b-2 font-medium text-xs sm:text-sm transition-colors flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 ${
                activeTab === 'profile'
                  ? 'border-red-600 text-red-600'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              <User size={16} className="flex-shrink-0" />
              <span className="whitespace-nowrap">{t('information')}</span>
            </button>
            <button
              onClick={() => setActiveTab('password')}
              className={`flex-1 sm:flex-none py-3 sm:py-4 px-2 sm:px-4 border-b-2 font-medium text-xs sm:text-sm transition-colors flex items-center justify-center sm:justify-start gap-1.5 sm:gap-2 ${
                activeTab === 'password'
                  ? 'border-red-600 text-red-600'
                  : 'border-transparent text-slate-500 hover:text-slate-700 hover:border-slate-300'
              }`}
            >
              <Lock size={16} className="flex-shrink-0" />
              <span className="whitespace-nowrap">{t('password')}</span>
            </button>
          </nav>
        </div>

        <div className="p-4 sm:p-6">
          {activeTab === 'profile' && (
            <div>
              <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-4 sm:mb-6">{t('update')}</h2>
              <ProfileForm />
            </div>
          )}

          {activeTab === 'password' && (
            <div>
              <h2 className="text-lg sm:text-xl font-semibold text-slate-900 mb-2">{t('password')}</h2>
              <p className="text-sm sm:text-base text-slate-600 mb-4 sm:mb-6">
                {t('passwordHint')}
              </p>
              <ChangePasswordForm />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
