'use client';
import dynamic from 'next/dynamic';
export default dynamic(() => import('./panel'), {
  ssr: false,
  loading: () => <p>Loading secure wallet…</p>,
});
