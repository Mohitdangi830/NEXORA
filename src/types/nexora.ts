import type { Timestamp } from 'firebase/firestore';

export type NavTab =
  | 'command'
  | 'projects'
  | 'files'
  | 'calendar'
  | 'opportunities'
  | 'ideas'
  | 'tasks'
  | 'team'
  | 'meetings'
  | 'ai'
  | 'automation'
  | 'analytics'
  | 'integrations'
  | 'settings';

export type WorkspaceRole = 'owner' | 'admin' | 'editor' | 'viewer';
export type ThemeMode = 'dark' | 'light';
export type AccentColor = 'violet' | 'cyan' | 'lime' | 'amber';
export type DensityMode = 'comfortable' | 'compact';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  bio?: string;
  theme: ThemeMode;
  accentColor: AccentColor;
  density: DensityMode;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface UserMembership {
  id: string;
  workspaceId: string;
  workspaceName: string;
  workspaceType: 'personal' | 'team';
  role: WorkspaceRole;
  joinedAt?: Timestamp;
}

export interface Workspace {
  id: string;
  name: string;
  description?: string;
  type: 'personal' | 'team';
  ownerId: string;
  accentColor: AccentColor;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface WorkspaceMember {
  id: string;
  uid: string;
  workspaceId: string;
  displayName: string;
  photoURL?: string;
  role: WorkspaceRole;
  inviteId?: string;
  joinedAt?: Timestamp;
  lastActiveAt?: Timestamp;
}

export interface Invitation {
  id: string;
  workspaceId: string;
  workspaceName: string;
  inviteeEmail: string;
  role: 'admin' | 'editor' | 'viewer';
  status: 'pending' | 'accepted' | 'declined';
  invitedBy: string;
  invitedByName: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ProjectStatus = 'Planning' | 'Development' | 'Testing' | 'Completed' | 'On Hold' | 'Archived';
export type PriorityLevel = 'Low' | 'Medium' | 'High' | 'Critical';

export interface Project {
  id: string;
  workspaceId: string;
  name: string;
  description?: string;
  coverImage?: string;
  category: string;
  technologies?: string[];
  ownerId: string;
  ownerName: string;
  memberIds?: string[];
  startDate?: string;
  targetDeadline?: string;
  completionDate?: string;
  status: ProjectStatus;
  priority: PriorityLevel;
  githubUrl?: string;
  deploymentUrl?: string;
  docsUrl?: string;
  notes?: string;
  progress: number;
  sourceIdeaId?: string;
  version?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProjectMilestone {
  id: string;
  workspaceId: string;
  projectId: string;
  title: string;
  dueDate?: string;
  status: 'Pending' | 'In Progress' | 'Completed';
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FolderItem {
  id: string;
  workspaceId: string;
  name: string;
  parentId?: string;
  projectId?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ProjectFile {
  id: string;
  workspaceId: string;
  name: string;
  folderId?: string;
  projectId?: string;
  mimeType: string;
  size: number;
  storagePath?: string;
  downloadUrl?: string;
  source: 'firebase' | 'google_drive' | 'external';
  version: number;
  starred: boolean;
  shared: boolean;
  ownerId: string;
  ownerName: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface WorkspaceEvent {
  id: string;
  workspaceId: string;
  name: string;
  description?: string;
  eventType: string;
  organizer?: string;
  date: string;
  time?: string;
  location?: string;
  meetingUrl?: string;
  registrationUrl?: string;
  lastRegistrationDate?: string;
  attendeeIds?: string[];
  checklist?: ChecklistItem[];
  notes?: string;
  status: 'Scheduled' | 'Attending' | 'Completed' | 'Cancelled';
  googleEventId?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type OpportunityStatus =
  | 'Interested'
  | 'Planning'
  | 'Registration Pending'
  | 'Registered'
  | 'Preparing'
  | 'Submitted'
  | 'Shortlisted'
  | 'Completed';

export interface Opportunity {
  id: string;
  workspaceId: string;
  name: string;
  category: string;
  organizer?: string;
  description?: string;
  website?: string;
  registrationUrl?: string;
  deadline?: string;
  eventDates?: string;
  location?: string;
  country?: string;
  state?: string;
  city?: string;
  latitude?: number | null;
  longitude?: number | null;
  mode: 'Online' | 'Offline' | 'Hybrid';
  eligibility?: string;
  teamSize?: string;
  prizeDetails?: string;
  skills?: string[];
  prepNotes?: string;
  status: OpportunityStatus;
  assignedMemberIds?: string[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type IdeaStatus =
  | 'New'
  | 'Under Discussion'
  | 'Approved'
  | 'In Development'
  | 'Completed'
  | 'Rejected'
  | 'Archived';

export interface Idea {
  id: string;
  workspaceId: string;
  title: string;
  description?: string;
  category: string;
  tags?: string[];
  priority: PriorityLevel;
  status: IdeaStatus;
  authorId: string;
  authorName: string;
  votesCount: number;
  voterIds?: string[];
  implementationPlan?: string;
  relatedProjectId?: string;
  relatedOpportunityId?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type TaskStatus = 'Todo' | 'In Progress' | 'Review' | 'Done';

export interface TaskItem {
  id: string;
  workspaceId: string;
  title: string;
  description?: string;
  taskType: string;
  assignedTo?: string;
  assignedToName?: string;
  dueDate?: string;
  priority: PriorityLevel;
  status: TaskStatus;
  projectId?: string;
  eventId?: string;
  checklist?: ChecklistItem[];
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ReminderItem {
  id: string;
  workspaceId: string;
  title: string;
  notes?: string;
  remindAt: string;
  recurrence: 'One-time' | 'Daily' | 'Weekly' | 'Custom';
  status: 'Active' | 'Snoozed' | 'Completed';
  targetUid?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface CommentItem {
  id: string;
  workspaceId: string;
  targetType: 'project' | 'idea' | 'event' | 'task' | 'opportunity';
  targetId: string;
  content: string;
  authorId: string;
  authorName: string;
  createdBy: string;
  createdAt?: Timestamp;
}

export interface AnnouncementItem {
  id: string;
  workspaceId: string;
  title: string;
  content: string;
  pinned: boolean;
  authorId: string;
  authorName: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MeetingActionItem {
  title: string;
  assignee?: string;
  suggestedDeadline?: string;
  priority?: string;
  converted?: boolean;
}

export interface MeetingNoteItem {
  id: string;
  workspaceId: string;
  title: string;
  meetingDate: string;
  rawNotes: string;
  summary?: string;
  decisions?: string[];
  actionItems?: MeetingActionItem[];
  projectId?: string;
  authorId: string;
  authorName: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface NotificationItem {
  id: string;
  workspaceId: string;
  targetUid: string;
  category: string;
  title: string;
  message: string;
  read: boolean;
  linkTab?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ActivityLogItem {
  id: string;
  workspaceId: string;
  actorId: string;
  actorName: string;
  action: string;
  entityType: string;
  entityTitle: string;
  createdBy: string;
  createdAt?: Timestamp;
}

export interface AutomationRule {
  id: string;
  workspaceId: string;
  name: string;
  trigger: string;
  action: string;
  description?: string;
  enabled: boolean;
  runCount: number;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
}

export interface AiConversation {
  id: string;
  workspaceId: string;
  title: string;
  contextType: string;
  messages?: AiChatMessage[];
  ownerId: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AchievementItem {
  id: string;
  workspaceId: string;
  title: string;
  issuer: string;
  dateEarned: string;
  category: string;
  description?: string;
  credentialUrl?: string;
  recipientName: string;
  projectId?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface IntegrationState {
  id: string;
  workspaceId: string;
  provider: 'github' | 'google_calendar' | 'google_drive' | 'gmail';
  connected: boolean;
  accountLabel?: string;
  lastSyncedAt?: string;
  createdBy: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}
