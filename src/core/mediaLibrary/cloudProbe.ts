import type { CloudAvailabilityProbe } from './ports'

export const FEATURE_SCAN_CLOUD_FILES = false

export class DisabledCloudAvailabilityProbe implements CloudAvailabilityProbe {
  async getAvailability(_relativePath: string): Promise<'local' | 'placeholder' | 'unknown'> {
    return 'unknown'
  }
}
