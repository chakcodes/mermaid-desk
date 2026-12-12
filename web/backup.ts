/** Optional integration point only. Local editing does not depend on an account or a provider. */
export interface DocumentSnapshot {
  readonly name: string
  readonly code: string
  readonly timestamp: number
}
export interface BackupProvider {
  backup(snapshot: DocumentSnapshot): Promise<string>
  restore(id: string): Promise<DocumentSnapshot>
  listBackups(): Promise<Array<{ id: string; name: string; timestamp: number }>>
}
