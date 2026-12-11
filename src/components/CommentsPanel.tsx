import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  limit,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { MessageSquare, Send, Trash2 } from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { clampStr, logActivity, makeId } from '../lib/workspaceService';
import { useNexora } from '../context/NexoraContext';
import type { CommentItem } from '../types/nexora';

interface CommentsPanelProps {
  targetType: CommentItem['targetType'];
  targetId: string;
  targetTitle: string;
}

export const CommentsPanel: React.FC<CommentsPanelProps> = ({ targetType, targetId, targetTitle }) => {
  const { activeWorkspaceId, user, canEdit, canManage, members, requestConfirm, pushToast } = useNexora();
  const [comments, setComments] = useState<CommentItem[]>([]);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);

  useEffect(() => {
    setComments([]);
    if (!activeWorkspaceId || !targetId) return;
    const q = query(
      collection(db, 'workspaces', activeWorkspaceId, 'comments'),
      where('workspaceId', '==', activeWorkspaceId),
      where('targetType', '==', targetType),
      where('targetId', '==', targetId),
      limit(50)
    );
    const unsub = onSnapshot(
      q,
      (snap) => {
        const list = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<CommentItem, 'id'>) }))
          .sort((a, b) => (a.createdAt?.seconds ?? 0) - (b.createdAt?.seconds ?? 0));
        setComments(list);
      },
      (err) => {
        console.warn('Comments listener error:', err.message);
      }
    );
    return unsub;
  }, [activeWorkspaceId, targetType, targetId]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeWorkspaceId || !user || !text.trim()) return;
    setSending(true);
    const commentId = makeId('cmt');
    const path = `workspaces/${activeWorkspaceId}/comments/${commentId}`;
    try {
      await setDoc(doc(db, 'workspaces', activeWorkspaceId, 'comments', commentId), {
        workspaceId: activeWorkspaceId,
        targetType,
        targetId,
        content: clampStr(text, 2000),
        authorId: user.uid,
        authorName: clampStr(user.displayName || user.email?.split('@')[0] || 'Member', 120),
        createdBy: user.uid,
        createdAt: serverTimestamp(),
      });
      await logActivity(activeWorkspaceId, user, `commented on ${targetType}`, targetType, targetTitle);

      // Deliver @mention notifications to mentioned workspace members (requires editor+ role per security rules)
      if (canEdit && text.includes('@')) {
        const lower = text.toLowerCase();
        const linkTab =
          targetType === 'project'
            ? 'projects'
            : targetType === 'idea'
            ? 'ideas'
            : targetType === 'task'
            ? 'tasks'
            : 'calendar';
        const mentioned = members.filter((m) => {
          if (m.uid === user.uid) return false;
          const first = m.displayName.split(' ')[0]?.toLowerCase() || '';
          const full = m.displayName.toLowerCase();
          return (first.length >= 2 && lower.includes(`@${first}`)) || lower.includes(`@${full}`);
        });
        await Promise.all(
          mentioned.slice(0, 5).map((m) =>
            setDoc(doc(db, 'workspaces', activeWorkspaceId, 'notifications', makeId('ntf')), {
              workspaceId: activeWorkspaceId,
              targetUid: m.uid,
              title: clampStr(`${user.displayName || 'Teammate'} mentioned you`, 160),
              message: clampStr(`On "${targetTitle}": ${text.trim()}`, 600),
              category: 'mention',
              read: false,
              linkTab,
              createdBy: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            }).catch(() => {})
          )
        );
      }

      setText('');
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, path);
    } finally {
      setSending(false);
    }
  };

  const handleDelete = (commentId: string) => {
    if (!activeWorkspaceId) return;
    requestConfirm({
      title: 'Delete comment?',
      description: 'This comment will be permanently removed from the discussion thread.',
      confirmLabel: 'Delete',
      destructive: true,
      onConfirm: async () => {
        try {
          await deleteDoc(doc(db, 'workspaces', activeWorkspaceId, 'comments', commentId));
          pushToast('Comment deleted.', 'info');
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, `workspaces/${activeWorkspaceId}/comments/${commentId}`);
        }
      },
    });
  };

  return (
    <div className="pt-5 border-t border-neutral-200 dark:border-[#222633]">
      <div className="flex items-center gap-2 text-xs font-semibold text-neutral-900 dark:text-white mb-3">
        <MessageSquare className="w-3.5 h-3.5 text-[var(--accent)]" />
        <span>Discussion ({comments.length})</span>
      </div>

      <div className="space-y-3 max-h-60 overflow-y-auto mb-3">
        {comments.length === 0 ? (
          <p className="text-xs text-neutral-500">No comments yet. Start a thread with @mentions or notes.</p>
        ) : (
          comments.map((c) => (
            <div
              key={c.id}
              className="py-2.5 border-b border-neutral-100 dark:border-[#1B1F2B] last:border-0 flex items-start justify-between gap-3"
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs">
                  <span className="font-medium text-neutral-900 dark:text-white">{c.authorName}</span>
                  <span className="text-neutral-400">·</span>
                  <span className="font-mono text-[11px] text-neutral-500">
                    {c.createdAt ? new Date(c.createdAt.seconds * 1000).toLocaleDateString() : 'Just now'}
                  </span>
                </div>
                <p className="mt-1 text-sm text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap break-words">
                  {c.content}
                </p>
              </div>
              {(c.authorId === user?.uid || canManage) && (
                <button
                  type="button"
                  onClick={() => handleDelete(c.id)}
                  className="p-1 text-neutral-400 hover:text-red-500 shrink-0 cursor-pointer"
                  aria-label="Delete comment"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))
        )}
      </div>

      <form onSubmit={handleSend} className="flex items-center gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          maxLength={2000}
          placeholder="Add a comment or @mention a teammate..."
          className="flex-1 px-3 py-2 text-xs rounded-md bg-neutral-50 dark:bg-[#0E1117] border border-neutral-300 dark:border-[#262C3C] text-neutral-900 dark:text-white focus:outline-none focus:border-[var(--accent)]"
        />
        <button
          type="submit"
          disabled={sending || !text.trim()}
          className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-md bg-[var(--accent)] hover:bg-[var(--accent-hover)] text-white cursor-pointer disabled:opacity-50"
        >
          <Send className="w-3.5 h-3.5" />
          <span>Post</span>
        </button>
      </form>
    </div>
  );
};
