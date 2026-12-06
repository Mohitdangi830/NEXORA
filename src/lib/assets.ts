import onboardingHeroImg from '../assets/images/nexora_onboarding_hero_1796577930283.jpg';
import projectCoverAlphaImg from '../assets/images/nexora_project_cover_alpha_1796577929609.jpg';
import projectCoverBetaImg from '../assets/images/nexora_project_cover_beta_1796577930776.jpg';

export const ONBOARDING_HERO_IMG = onboardingHeroImg;
export const PROJECT_COVER_ALPHA = projectCoverAlphaImg;
export const PROJECT_COVER_BETA = projectCoverBetaImg;

export const PROJECT_COVERS = [
  PROJECT_COVER_ALPHA,
  PROJECT_COVER_BETA,
  ONBOARDING_HERO_IMG,
] as const;

const LEGACY_ASSET_MAP: Record<string, string> = {
  '/src/assets/images/nexora_project_cover_alpha_1796577929609.jpg': PROJECT_COVER_ALPHA,
  '/src/assets/images/nexora_project_cover_beta_1796577930776.jpg': PROJECT_COVER_BETA,
  '/src/assets/images/nexora_onboarding_hero_1796577930283.jpg': ONBOARDING_HERO_IMG,
};

/**
 * Resolves project cover URLs so legacy Firestore paths saved as /src/assets/...
 * still load cleanly in production Vite bundles.
 */
export function resolveProjectCover(coverUrl?: string | null): string {
  const trimmed = (coverUrl || '').trim();
  if (!trimmed) return PROJECT_COVER_ALPHA;
  if (LEGACY_ASSET_MAP[trimmed]) return LEGACY_ASSET_MAP[trimmed];
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/assets/') || trimmed.startsWith('data:image/')) {
    return trimmed;
  }
  return PROJECT_COVER_ALPHA;
}
