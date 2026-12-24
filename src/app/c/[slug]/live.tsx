'use client';

import { useCallback, useMemo, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import { FlowProvider, type Step } from '@/components/campaign/flow';
import { LandingScreen, TermsScreen, VerifyScreen } from '@/components/campaign/screens-entry';
import { CouponScreen, GiftsScreen, OpeningScreen, ResultScreen } from '@/components/campaign/screens-draw';
import { httpGateway } from '@/lib/http-gateway';
import { campaignBasePath } from '@/lib/short-links';
import type { PublicCampaign } from '@/lib/types';
import type { ThemeManifest } from '@/themes/registry';

/** Production wiring: real HTTP gateway + URL navigation. URLs carry only the campaign slug and step — never PII or references. */
export function LiveProvider({ campaign, theme, children }: { campaign: PublicCampaign; theme: ThemeManifest; children: ReactNode }) {
  const router = useRouter();
  const gateway = useMemo(() => httpGateway(campaign.slug), [campaign.slug]);
  const go = useCallback((step: Step, opts?: { replace?: boolean }) => {
    const url = `${campaignBasePath(campaign.slug)}${step === 'landing' ? '' : `/${step}`}`;
    if (opts?.replace) router.replace(url); else router.push(url);
  }, [router, campaign.slug]);
  return <FlowProvider campaign={campaign} theme={theme} gateway={gateway} go={go} simulationLabel={null}>{children}</FlowProvider>;
}

const SCREENS: Record<Step, () => ReactNode> = {
  landing: () => <LandingScreen />, terms: () => <TermsScreen />, verify: () => <VerifyScreen />,
  gifts: () => <GiftsScreen />, opening: () => <OpeningScreen />, coupon: () => <CouponScreen />, result: () => <ResultScreen />,
};
export function LiveScreen({ step }: { step: Step }) { return <>{SCREENS[step]()}</>; }
