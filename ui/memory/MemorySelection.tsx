'use client';

import { useMemo, useState, type ReactNode } from 'react';
import { Trash2 } from 'lucide-react';
import type { Collection, Memory } from '../types';
import { useAppActions, useMemorySave } from '../layout/AppActions';
import { Button } from '../primitives/Button';
import { Dialog } from '../primitives/Overlay';
import { CollectionPicker } from '../features/CollectionPicker';
import { TagsDialog } from '../features/TagsDialog';
import { plural } from '../lib/format';
import { SelectionBar } from './MemoryCollection';
import type { usePagedMemories } from './usePagedMemories';

type PagedList = ReturnType<typeof usePagedMemories>;

/** Actions on a single card of a paged list: star, check off the to-do, retry processing */
export function useCardActions(list: PagedList) {
  const { memories: loader, reportError } = useAppActions();
  const save = useMemorySave();
  return {
    toggleFavorite: (m: Memory) => {
      list.patch([m.id], (x) => ({ ...x, favorite: !x.favorite }));
      list.bump(m.favorite ? -1 : 1, ['favorites']);
      save((a) => a.update(m.id, { favorite: !m.favorite }));
    },
    toggleTodo: (m: Memory) => {
      // A product without a to-do can still be checked off as bought
      if (!m.todo && m.kind !== 'product') return;
      const todo = m.todo ? { ...m.todo, done: !m.todo.done } : { verb: 'buy' as const, done: true };
      list.patch([m.id], (x) => ({ ...x, todo }));
      save((a) => a.update(m.id, { todo }));
    },
    retry: (m: Memory) => {
      if (!loader) return;
      list.patch([m.id], (x) => ({ ...x, status: 'processing', error: undefined }));
      loader.process(m.id).then(
        (fresh) => list.merge([fresh]),
        (e: unknown) => reportError?.(e instanceof Error ? e.message : 'Could not retry')
      );
    },
  };
}

/**
 * The selection bar with its dialogs: add to collections, add tags, delete.
 * `extra` — more buttons for the bar (e.g. "Remove from collection").
 */
export function MemorySelection({
  list,
  selected,
  onClear,
  collections,
  extra,
}: {
  list: PagedList;
  selected: string[];
  onClear: () => void;
  /** Collections to offer in "Add to collection" */
  collections: Collection[];
  extra?: ReactNode;
}) {
  const save = useMemorySave();
  const [picker, setPicker] = useState(false);
  const [tagging, setTagging] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const knownTags = useMemo(() => [...new Set(Object.values(list.store).flatMap((m) => m.tags))].sort(), [list.store]);

  const addToCollections = (collectionIds: string[]) => {
    const ids = selected;
    list.patch(ids, (m) => ({ ...m, collectionIds: [...new Set([...m.collectionIds, ...collectionIds])] }));
    save((a) => a.addToCollections(ids, collectionIds));
    onClear();
  };
  const addTags = (tags: string[]) => {
    const ids = selected;
    list.patch(ids, (m) => ({ ...m, tags: [...new Set([...m.tags, ...tags])], suggestedTags: m.suggestedTags?.filter((t) => !tags.includes(t)) }));
    save((a) => a.addTags(ids, tags));
    onClear();
  };
  const removeSelected = () => {
    const ids = selected;
    list.drop(ids);
    save((a) => a.remove(ids));
    setConfirmDelete(false);
    onClear();
  };

  return (
    <>
      <SelectionBar
        count={selected.length}
        onClear={onClear}
        onAddToCollection={() => setPicker(true)}
        onTag={() => setTagging(true)}
        onDelete={() => setConfirmDelete(true)}
        extra={extra}
      />
      <CollectionPicker open={picker} onClose={() => setPicker(false)} collections={collections} count={selected.length} onDone={addToCollections} />
      <TagsDialog open={tagging} onClose={() => setTagging(false)} count={selected.length} suggestions={knownTags} onDone={addTags} />
      <Dialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        size="sm"
        title={`Delete ${selected.length} ${plural(selected.length, 'memory', 'memories', 'memories')}?`}
        description="Their files, tags, chats and search index will be deleted. This can’t be undone."
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
            <Button variant="danger" icon={<Trash2 className="size-4" />} onClick={removeSelected} className="bg-danger text-white hover:bg-danger/90">
              Delete
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">
          {selected
            .slice(0, 3)
            .map((id) => list.store[id]?.title)
            .filter(Boolean)
            .join(' · ')}
          {selected.length > 3 && ` and ${selected.length - 3} more`}
        </p>
      </Dialog>
    </>
  );
}
