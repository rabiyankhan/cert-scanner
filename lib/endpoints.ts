import endpointGroups from '../config/endpoints.json'
import type { EndpointConfig, EndpointGroupConfig } from './types'

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/https?:\/\//g, '')
    .replace(/\.git$/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'repo'
}

function buildEndpointId(repo: string, environment: string, label: string): string {
  return [slugify(repo), slugify(environment), slugify(label)]
    .filter(Boolean)
    .join('-')
}

export function normalizeEndpointGroups(groups: EndpointGroupConfig[] = []): EndpointConfig[] {
  const endpoints: EndpointConfig[] = []

  groups.forEach((group) => {
    const repo = group.repo?.trim() || 'repo'
    const branch = group.branch?.trim()

    const addEntry = (
      environment: 'sandbox' | 'staging' | 'prod',
      entry?: { label: string; certMonitorGithubPath: string },
      index = 0
    ) => {
      if (!entry?.certMonitorGithubPath) return

      const label = entry.label || `${environment}-${index + 1}`
      endpoints.push({
        id: buildEndpointId(repo, environment, label),
        label,
        repo,
        branch,
        environment,
        certMonitorGithubPath: entry.certMonitorGithubPath,
        monitoredCertType: 'client',
      })
    }

    if (group.sandbox) addEntry('sandbox', group.sandbox)
    ;(group.staging ?? []).forEach((entry, index) => addEntry('staging', entry, index))
    ;(group.prod ?? []).forEach((entry, index) => addEntry('prod', entry, index))
  })

  return endpoints
}

export const endpoints = normalizeEndpointGroups(endpointGroups as EndpointGroupConfig[])
