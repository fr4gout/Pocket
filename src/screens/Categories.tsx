import { useState } from 'react';
import { deletionBlockers, type Category, type CategoryKind } from '../engine';
import { commit, del, put, uid, useApp } from '../data/store';
import { CATEGORY_ICONS, Icon } from '../ui/icons';
import { categoryColor } from '../ui/colors';
import { Sheet, useConfirm } from '../ui/overlay';
import { Badge, Button, Field, Glyph, IconButton, PageHeader, Segmented, TextInput, cx } from '../ui/primitives';

export function Categories() {
  const ledger = useApp((s) => s.ledger);
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [sheet, setSheet] = useState<{ open: boolean; cat?: Category }>({ open: false });
  const counts = new Map<string, number>();
  for (const t of ledger.transactions) if (t.categoryId) counts.set(t.categoryId, (counts.get(t.categoryId) ?? 0) + 1);
  const list = ledger.categories.filter((c) => c.kind === kind).sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));

  return (
    <div className="page">
      <PageHeader
        title="Categories"
        sub="Organise income and spending"
        actions={
          <Button variant="primary" icon="plus" onClick={() => setSheet({ open: true })}>
            New category
          </Button>
        }
      />
      <div className="toolbar">
        <Segmented label="Kind" value={kind} onChange={setKind} options={[{ value: 'expense', label: 'Spending' }, { value: 'income', label: 'Income' }]} />
      </div>
      <div className="card mat-solid list">
        {list.map((c) => (
          <div key={c.id} className={cx('list-row', c.archived && 'is-muted')}>
            <Glyph icon={c.icon} color={categoryColor(c)} />
            <button className="list-main" onClick={() => setSheet({ open: true, cat: c })}>
              <span className="list-title">
                {c.name}
                {c.archived && <Badge>Archived</Badge>}
                {ledger.budgets.some((b) => b.categoryId === c.id) && <Badge tone="outline">Budgeted</Badge>}
              </span>
              <span className="list-meta">{counts.get(c.id) ?? 0} transactions</span>
            </button>
            <IconButton icon="edit" label={`Edit ${c.name}`} size="sm" onClick={() => setSheet({ open: true, cat: c })} />
          </div>
        ))}
      </div>
      <CategorySheet open={sheet.open} cat={sheet.cat} kind={kind} onClose={() => setSheet({ open: false })} />
    </div>
  );
}

function CategorySheet({ open, cat, kind, onClose }: { open: boolean; cat?: Category; kind: CategoryKind; onClose: () => void }) {
  const ledger = useApp((s) => s.ledger);
  const confirm = useConfirm();
  const [name, setName] = useState('');
  const [icon, setIcon] = useState('tag');
  const [err, setErr] = useState('');
  const [lastOpen, setLastOpen] = useState(false);
  if (open !== lastOpen) {
    setLastOpen(open);
    if (open) {
      setName(cat?.name ?? '');
      setIcon(cat?.icon ?? (kind === 'income' ? 'plus' : 'tag'));
      setErr('');
    }
  }
  const k = cat?.kind ?? kind;

  const save = async () => {
    const n = name.trim();
    if (!n) return setErr('Name the category');
    if (ledger.categories.some((c) => c.id !== cat?.id && c.kind === k && c.name.toLowerCase() === n.toLowerCase())) return setErr('That name is already used');
    await commit([put('categories', { id: cat?.id ?? uid(), name: n, kind: k, icon, archived: cat?.archived ?? false })], { undoable: cat ? 'Category updated' : 'Category created' });
    onClose();
  };

  const remove = async () => {
    if (!cat) return;
    const blockers = deletionBlockers(ledger, 'category', cat.id);
    if (blockers.length) {
      const ok = await confirm({ title: 'Category in use', body: `${blockers.join('. ')}. Archive it to hide it from pickers while keeping history.`, confirm: cat.archived ? 'Unarchive' : 'Archive' });
      if (ok) await commit([put('categories', { ...cat, archived: !cat.archived })]);
      onClose();
      return;
    }
    await commit([del('categories', cat.id)], { undoable: 'Category deleted' });
    onClose();
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      size="sm"
      title={cat ? 'Edit category' : `New ${k} category`}
      footer={
        <>
          {cat && (
            <Button variant="ghost" icon="trash" onClick={remove}>
              {cat.archived ? 'Unarchive' : 'Delete'}
            </Button>
          )}
          <Button variant="primary" onClick={save}>
            Save
          </Button>
        </>
      }
    >
      <div className="form-stack">
        <Field label="Name" error={err}>
          <TextInput value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={40} invalid={!!err} />
        </Field>
        <Field label="Icon">
          <div className="icon-grid" role="radiogroup" aria-label="Icon">
            {CATEGORY_ICONS.map((i) => (
              <button key={i} type="button" role="radio" aria-checked={icon === i} aria-label={i} className={cx('icon-pick', icon === i && 'is-active')} onClick={() => setIcon(i)}>
                <Icon name={i} size={17} />
              </button>
            ))}
          </div>
        </Field>
        <div className="cat-preview">
          <Glyph icon={icon} color={categoryColor({ id: cat?.id ?? name, icon })} /> <span>{name || 'Preview'}</span>
        </div>
      </div>
    </Sheet>
  );
}
