export interface ApiResponse<T = any> {
  success: boolean;
  message: string;
  data: T | null;
  error: {
    code: string;
    details?: Array<{ field?: string; message: string }> | any;
  } | null;
}

export interface JwtPayload {
  sub: string;
  phone: string;
  role: string;
  status: string;
  iat?: number;
  exp?: number;
}
