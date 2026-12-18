'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Lock, Mail, ArrowRight, Shield } from 'lucide-react';
import { useApp } from '@/lib/auth-context';
import { BrandLogo } from '@/components/BrandLogo';

const FormSchema = z.object({
  email: z.string().email('Enter a valid work email'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
});

type FormValues = z.infer<typeof FormSchema>;

const DEMO_PERSONAS = [
  { label: 'Sales Rep', email: 'rep.alex@vanguard-crm.example' },
  { label: 'Sales Manager', email: 'manager.elena@vanguard-crm.example' },
  { label: 'Marketing User', email: 'marketing.marcus@vanguard-crm.example' },
  { label: 'Support User', email: 'support.claire@vanguard-crm.example' },
  { label: 'CRM Admin', email: 'admin.devon@vanguard-crm.example' },
];

export default function LoginPage() {
  const { login, toast } = useApp();
  const router = useRouter();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormValues>({
    resolver: zodResolver(FormSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: FormValues) => {
    setErrorMsg(null);
    try {
      const user = await login(values.email, values.password);
      toast({
        title: `Welcome back, ${user.firstName}`,
        description: `Signed into ${user.organization.name} (${user.role})`,
        variant: 'success',
      });
      router.push('/dashboard');
    } catch (err) {
      setErrorMsg((err as Error).message || 'Authentication failed');
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center items-center px-4 py-12 bg-slate-50 dark:bg-[#090d16]">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1623] p-8 shadow-xl">
        <div className="flex items-center justify-between mb-6">
          <Link href="/">
            <BrandLogo />
          </Link>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400">
            <Shield className="w-3.5 h-3.5" /> TLS &amp; RBAC
          </span>
        </div>

        <h1 className="text-2xl font-bold tracking-tight">Sign in to ClientSphere</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Authenticate with your organization credentials to access your role workspace.
        </p>

        {errorMsg && (
          <div
            role="alert"
            className="mt-4 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-700 dark:text-red-300"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit(onSubmit)} className="mt-6 space-y-4">
          <div>
            <label htmlFor="email" className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
              Work Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                id="email"
                type="email"
                autoComplete="email"
                {...register('email')}
                placeholder="name@vanguard-crm.example"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
            </div>
            {errors.email && <p className="mt-1 text-xs text-red-500">{errors.email.message}</p>}
          </div>

          <div>
            <label htmlFor="password" className="block text-xs font-semibold uppercase tracking-wide text-slate-600 dark:text-slate-300 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                {...register('password')}
                placeholder="••••••••••••"
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-9 pr-3 py-2.5 text-sm outline-none focus:border-indigo-500"
              />
            </div>
            {errors.password && <p className="mt-1 text-xs text-red-500">{errors.password.message}</p>}
          </div>

          <button
            type="submit"
            disabled={isSubmitting}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 text-white py-2.5 text-sm font-semibold transition-colors"
          >
            {isSubmitting ? 'Signing in...' : 'Sign In'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
            Synthetic Sandbox Personas (Standard Auth Required)
          </p>
          <div className="flex flex-wrap gap-1.5">
            {DEMO_PERSONAS.map((p) => (
              <button
                key={p.email}
                type="button"
                onClick={() => setValue('email', p.email)}
                className="text-[11px] font-medium px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
