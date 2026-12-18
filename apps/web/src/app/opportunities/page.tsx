'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

export default function OpportunitiesIndexPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace('/opportunities/pipeline');
  }, [router]);
  return null;
}
