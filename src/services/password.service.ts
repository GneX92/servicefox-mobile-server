import bcrypt from 'bcrypt'

export class PasswordService {
  static normalize(hash: string): string {
    if (hash.startsWith('$2y$')) return '$2b$' + hash.slice(4)
    return hash
  }

  static async verify(plain: string, hash: string): Promise<boolean> {
    const normalized = PasswordService.normalize(hash)
    try {
      return await bcrypt.compare(plain, normalized)
    } catch {
      return false
    }
  }
}

export default PasswordService
