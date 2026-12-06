import { z } from 'zod';

export const UserRoleSchema = z.enum([
  'STANDARD_USER',
  'MEETING_HOST',
  'TEAM_ADMIN',
  'PLATFORM_ADMIN',
]);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const AccountStatusSchema = z.enum(['ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION']);
export type AccountStatus = z.infer<typeof AccountStatusSchema>;

export const PresenceStatusSchema = z.enum(['ONLINE', 'AWAY', 'BUSY', 'IN_MEETING', 'OFFLINE']);
export type PresenceStatus = z.infer<typeof PresenceStatusSchema>;

export const MeetingStatusSchema = z.enum(['SCHEDULED', 'LIVE', 'ENDED', 'CANCELLED']);
export type MeetingStatus = z.infer<typeof MeetingStatusSchema>;

export const AdmissionStatusSchema = z.enum(['WAITING', 'ADMITTED', 'DENIED', 'LEFT', 'REMOVED']);
export type AdmissionStatus = z.infer<typeof AdmissionStatusSchema>;

export const TaskStatusSchema = z.enum(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;

export const TaskPrioritySchema = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);
export type TaskPriority = z.infer<typeof TaskPrioritySchema>;

export const ChannelTypeSchema = z.enum(['DIRECT', 'GROUP', 'TEAM', 'MEETING']);
export type ChannelType = z.infer<typeof ChannelTypeSchema>;

export const RegisterInputSchema = z.object({
  email: z.string().email('Please enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .regex(/[A-Z]/, 'Password must include an uppercase letter')
    .regex(/[0-9]/, 'Password must include a number'),
  displayName: z.string().min(2, 'Display name must be at least 2 characters').max(80),
  title: z.string().max(100).optional(),
});
export type RegisterInput = z.infer<typeof RegisterInputSchema>;

export const LoginInputSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});
export type LoginInput = z.infer<typeof LoginInputSchema>;

export const CreateMeetingSchema = z.object({
  title: z.string().min(2).max(120),
  description: z.string().max(1000).optional(),
  scheduledAt: z.string().datetime().optional(),
  teamId: z.string().optional(),
  waitingRoomEnabled: z.boolean().default(true),
  recordingConsentRequired: z.boolean().default(true),
  allowScreenShare: z.boolean().default(true),
  allowWhiteboard: z.boolean().default(true),
  muteOnEntry: z.boolean().default(false),
});
export type CreateMeetingInput = z.infer<typeof CreateMeetingSchema>;

export const CreateTaskSchema = z.object({
  title: z.string().min(1).max(200),
  description: z.string().max(2000).optional(),
  priority: TaskPrioritySchema.default('MEDIUM'),
  status: TaskStatusSchema.default('TODO'),
  dueDate: z.string().datetime().optional().nullable(),
  projectId: z.string().optional().nullable(),
  teamId: z.string().optional().nullable(),
  meetingId: z.string().optional().nullable(),
  assigneeId: z.string().optional().nullable(),
});
export type CreateTaskInput = z.infer<typeof CreateTaskSchema>;

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export interface WhiteboardOp {
  id: string;
  boardId: string;
  action: 'ADD' | 'UPDATE' | 'DELETE' | 'VOTE' | 'CLEAR';
  object?: {
    id: string;
    type: 'stroke' | 'rect' | 'circle' | 'line' | 'arrow' | 'text' | 'sticky';
    payload: Record<string, unknown>;
    zIndex: number;
    votesCount: number;
    createdById: string;
  };
  objectId?: string;
  actorId: string;
  timestamp: number;
}
