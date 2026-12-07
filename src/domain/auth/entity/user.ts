export interface IUser {
  readonly id: string;
  readonly name: string;
  /** Normalizado por `normalizeEmail`. */
  readonly email: string;
  readonly passwordHash: string;
  readonly createdAt: Date;
}

/** O que sai pela API: nunca o hash. */
export interface IUserView {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export function toUserView(user: IUser): IUserView {
  return { id: user.id, name: user.name, email: user.email };
}
