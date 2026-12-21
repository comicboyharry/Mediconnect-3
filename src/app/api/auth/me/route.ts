import { NextResponse } from 'next/server';
import { getCurrentUser } from '@/lib/auth';
import { getPermissionsForRole, getHomeRouteForRole } from '@/lib/rbac';
import { getIntegrationStatus } from '@/lib/env';

export async function GET() {
  const user = await getCurrentUser();
  const integration = getIntegrationStatus();
  if (!user) {
    return NextResponse.json({ user: null, permissions: [], integration });
  }
  return NextResponse.json({
    user,
    permissions: getPermissionsForRole(user.role),
    redirectTo: getHomeRouteForRole(user.role),
    integration,
  });
}
