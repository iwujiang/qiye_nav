export interface User { id: string; username: string; nickname?: string; role: 'admin' | 'user'; disabled: boolean; mustChangePassword: boolean }
export interface Category { id: string; name: string; parentId: string | null; ownerId: string | null; priority: number; deletedAt?: number | null; deleteBatch?: string | null }
export interface Link { id: string; ownerId: string; categoryId: string; name: string; url: string; icon: string; description: string; public: boolean; status: 'pending' | 'approved' | 'rejected'; reason: string; priority: number; deletedAt: number | null; deleteBatch?: string | null; createdAt: number; updatedAt: number; tags: string[]; pinned: boolean; pinPriority: number; ownerName?: string }
export interface Tag { id: string; ownerId: string; name: string }
export interface Preferences { theme: 'clean' | 'tech' | 'warm'; primary: string; card: string; engine: string }
export interface Settings { name: string; tagline: string; maxDepth: number; defaultTheme: string; defaultEngine: string; engines: { id: string; name: string; url: string; enabled: boolean }[] }
export interface Notice { id: string; title: string; message: string; linkId: string | null; read: boolean; createdAt: number }
