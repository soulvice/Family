import React, { useState, useRef, useEffect, useCallback } from 'react'
import { useEditor, EditorContent } from '@tiptap/react'
import type { Editor } from '@tiptap/core'
import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit'
import Underline from '@tiptap/extension-underline'
import Link from '@tiptap/extension-link'
import { TaskList } from '@tiptap/extension-task-list'
import { TaskItem } from '@tiptap/extension-task-item'
import Placeholder from '@tiptap/extension-placeholder'
import Image from '@tiptap/extension-image'
import Highlight from '@tiptap/extension-highlight'
import Typography from '@tiptap/extension-typography'
import Superscript from '@tiptap/extension-superscript'
import Subscript from '@tiptap/extension-subscript'
import TextAlign from '@tiptap/extension-text-align'
import Suggestion from '@tiptap/suggestion'
import type { SuggestionProps, SuggestionKeyDownProps } from '@tiptap/suggestion'
import {
  Undo2, Redo2, Bold, Italic, Strikethrough, Underline as UnderlineIcon,
  Code, Code2, Link as LinkIcon, TextQuote,
  AlignLeft, AlignCenter, AlignRight, AlignJustify, Superscript as SuperscriptIcon,
  Subscript as SubscriptIcon, Image as ImageIcon, Highlighter,
  List, ListOrdered, ListChecks, ChevronDown, MoreHorizontal,
} from 'lucide-react'
import {
  Toolbar, ToolbarButton, ToolbarGroup, ToolbarSeparator,
} from '@/components/ui/toolbar'
import {
  Tooltip, TooltipProvider, TooltipTrigger, TooltipPopup,
} from '@/components/ui/tooltip'
import {
  Menu, MenuTrigger, MenuPopup, MenuItem, MenuSeparator,
  MenuGroupLabel, MenuCheckboxItem,
} from '@/components/ui/menu'
import {
  Popover, PopoverTrigger, PopoverPopup,
} from '@/components/ui/popover'

// ─── Types ─────────────────────────────────────────────────────────────────────

export type SaveStatus = 'idle' | 'pending' | 'saving' | 'saved' | 'error'

// ─── Helpers ──────────────────────────────────────────────────────────────────

function parseContent(body: string): Record<string, unknown> | string {
  if (!body || body.trim() === '') return ''
  const t = body.trimStart()
  if (t.startsWith('{')) {
    try { return JSON.parse(body) as Record<string, unknown> } catch { /* not json */ }
  }
  return body
    .split(/\n\n+/)
    .map((p) => `<p>${p.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>')}</p>`)
    .join('') || '<p></p>'
}

// ─── Hashtag decoration ───────────────────────────────────────────────────────

const hashtagPluginKey = new PluginKey('hashtags')
const HashtagHighlight = Extension.create({
  name: 'hashtagHighlight',
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: hashtagPluginKey,
        props: {
          decorations(state) {
            const decos: Decoration[] = []
            const re = /#(\w+)/g
            state.doc.descendants((node, pos) => {
              if (!node.isText || !node.text) return
              let m: RegExpExecArray | null
              re.lastIndex = 0
              while ((m = re.exec(node.text)) !== null) {
                decos.push(Decoration.inline(pos + m.index, pos + m.index + m[0].length, { class: 'note-hashtag' }))
              }
            })
            return DecorationSet.create(state.doc, decos)
          },
        },
      }),
    ]
  },
})

// ─── Slash command items ──────────────────────────────────────────────────────

interface SlashItem {
  title: string
  desc: string
  icon: string
  command: (editor: Editor) => void
}

const SLASH_ITEMS: SlashItem[] = [
  { title: 'Heading 1',      desc: 'Big section title',       icon: 'H1',   command: (e) => e.chain().focus().setHeading({ level: 1 }).run() },
  { title: 'Heading 2',      desc: 'Medium section title',    icon: 'H2',   command: (e) => e.chain().focus().setHeading({ level: 2 }).run() },
  { title: 'Heading 3',      desc: 'Small section title',     icon: 'H3',   command: (e) => e.chain().focus().setHeading({ level: 3 }).run() },
  { title: 'Bullet List',    desc: 'Unordered list',          icon: '•',    command: (e) => e.chain().focus().toggleBulletList().run() },
  { title: 'Numbered List',  desc: 'Ordered list',            icon: '1.',   command: (e) => e.chain().focus().toggleOrderedList().run() },
  { title: 'Task List',      desc: 'Checkable items',         icon: '✓',    command: (e) => e.chain().focus().toggleTaskList().run() },
  { title: 'Code Block',     desc: 'Code with monospace font', icon: '</>', command: (e) => e.chain().focus().toggleCodeBlock().run() },
  { title: 'Quote',          desc: 'Indented blockquote',     icon: '❝',   command: (e) => e.chain().focus().toggleBlockquote().run() },
  { title: 'Divider',        desc: 'Horizontal rule',         icon: '—',   command: (e) => e.chain().focus().setHorizontalRule().run() },
]

// ─── Popup state ──────────────────────────────────────────────────────────────

interface PopupState<T> {
  items: T[]
  selectedIndex: number
  rect: DOMRect
  command: (item: T) => void
}

// ─── Tab/Shift-Tab handler ────────────────────────────────────────────────────

const TabHandler = Extension.create({
  name: 'tabHandler',
  priority: 150,
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        const { $from } = this.editor.state.selection
        for (let d = $from.depth; d > 0; d--) {
          const name = $from.node(d).type.name
          if (name === 'listItem') { this.editor.commands.sinkListItem('listItem'); return true }
          if (name === 'taskItem') { this.editor.commands.sinkListItem('taskItem'); return true }
        }
        return this.editor.commands.insertContent('    ')
      },
      'Shift-Tab': () => {
        const { $from } = this.editor.state.selection
        for (let d = $from.depth; d > 0; d--) {
          const name = $from.node(d).type.name
          if (name === 'listItem') { this.editor.commands.liftListItem('listItem'); return true }
          if (name === 'taskItem') { this.editor.commands.liftListItem('taskItem'); return true }
        }
        return true
      },
    }
  },
})

// ─── List backspace fix ───────────────────────────────────────────────────────

const ListBackspaceFix = Extension.create({
  name: 'listBackspaceFix',
  priority: 200,
  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { selection } = this.editor.state
        if (!selection.empty || selection.$from.parentOffset !== 0) return false
        const depth = selection.$from.depth
        if (depth < 2) return false
        const grandParent = selection.$from.node(depth - 1)
        const typeName = grandParent.type.name
        if (typeName !== 'listItem' && typeName !== 'taskItem') return false
        return this.editor.commands.liftListItem(typeName)
      },
    }
  },
})

// ─── Slash command extension factory ─────────────────────────────────────────

function makeSlashCommandExtension(
  setMenu: (s: PopupState<SlashItem> | null) => void,
  menuRef: React.MutableRefObject<PopupState<SlashItem> | null>,
) {
  return Extension.create({
    name: 'slashCommand',
    addProseMirrorPlugins() {
      return [
        Suggestion<SlashItem>({
          editor: this.editor,
          char: '/',
          allowSpaces: false,
          startOfLine: false,
          items: ({ query }) => {
            const q = query.toLowerCase()
            return SLASH_ITEMS.filter(
              (i) => !q || i.title.toLowerCase().includes(q) || i.desc.toLowerCase().includes(q),
            )
          },
          command: ({ editor, range, props }) => {
            editor.chain().focus().deleteRange(range).run()
            props.command(editor)
          },
          render: () => ({
            onStart: (props: SuggestionProps<SlashItem>) => {
              const rect = props.clientRect?.()
              if (!rect) return
              const s: PopupState<SlashItem> = { items: props.items, selectedIndex: 0, rect, command: props.command }
              setMenu(s); menuRef.current = s
            },
            onUpdate: (props: SuggestionProps<SlashItem>) => {
              const rect = props.clientRect?.()
              if (!rect) return
              const s: PopupState<SlashItem> = { items: props.items, selectedIndex: 0, rect, command: props.command }
              setMenu(s); menuRef.current = s
            },
            onKeyDown: ({ event }: SuggestionKeyDownProps) => {
              const s = menuRef.current
              if (!s || s.items.length === 0) return false
              if (event.key === 'ArrowDown') {
                const n = { ...s, selectedIndex: (s.selectedIndex + 1) % s.items.length }
                setMenu(n); menuRef.current = n; return true
              }
              if (event.key === 'ArrowUp') {
                const n = { ...s, selectedIndex: (s.selectedIndex - 1 + s.items.length) % s.items.length }
                setMenu(n); menuRef.current = n; return true
              }
              if (event.key === 'Enter' || event.key === 'Tab') {
                s.command(s.items[s.selectedIndex]!); return true
              }
              if (event.key === 'Escape') { setMenu(null); menuRef.current = null; return true }
              return false
            },
            onExit: () => { setMenu(null); menuRef.current = null },
          }),
        }),
      ]
    },
  })
}

// ─── Suggestion popup ─────────────────────────────────────────────────────────

function SuggestionPopup<T>({
  state,
  renderItem,
  onSelect,
}: {
  state: PopupState<T>
  renderItem: (item: T, i: number, active: boolean) => React.ReactNode
  onSelect: (item: T) => void
}) {
  const ref = useRef<HTMLDivElement>(null)
  const { rect, items, selectedIndex } = state

  useEffect(() => {
    const container = ref.current
    if (!container) return
    const activeEl = container.children[selectedIndex] as HTMLElement | undefined
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [selectedIndex])

  if (items.length === 0) return null

  const top = rect.bottom + 6
  const left = Math.min(rect.left, window.innerWidth - 280)

  return (
    <div
      ref={ref}
      style={{
        position: 'fixed', top, left, zIndex: 9999,
        background: 'hsl(var(--popover))', border: '1px solid hsl(var(--border))',
        borderRadius: '10px', minWidth: '220px', maxWidth: '340px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
        maxHeight: '320px', overflowY: 'auto',
        padding: '0.3rem',
      }}
    >
      {items.map((item, i) => (
        <div key={i} onMouseDown={(e) => { e.preventDefault(); onSelect(item) }}>
          {renderItem(item, i, i === state.selectedIndex)}
        </div>
      ))}
    </div>
  )
}

// ─── Highlight colours ────────────────────────────────────────────────────────

const HIGHLIGHT_COLORS = [
  { label: 'Yellow', color: '#fbbf24' },
  { label: 'Green',  color: '#34d399' },
  { label: 'Blue',   color: '#60a5fa' },
  { label: 'Pink',   color: '#f472b6' },
  { label: 'Purple', color: '#a78bfa' },
  { label: 'Red',    color: '#f87171' },
]

// ─── Tooltip toolbar button ───────────────────────────────────────────────────

function TB({
  title, active, onAction, children,
}: {
  title: string
  active?: boolean
  onAction: () => void
  children: React.ReactNode
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <ToolbarButton
            aria-label={title}
            data-pressed={active ? '' : undefined}
            onMouseDown={(e: React.MouseEvent) => { e.preventDefault(); onAction() }}
            className="size-7 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent data-[pressed]:text-foreground data-[pressed]:bg-accent transition-colors"
          />
        }
      >
        <span className="[&>svg]:size-3.5">{children}</span>
      </TooltipTrigger>
      <TooltipPopup sideOffset={8}>{title}</TooltipPopup>
    </Tooltip>
  )
}

// ─── NoteEditor ───────────────────────────────────────────────────────────────

export function NoteEditor({
  noteId,
  initialContent,
  onSave,
  onSaveStatus,
  placeholder = 'Start writing… type / for commands',
}: {
  noteId: string
  initialContent: string
  onSave: (json: string) => Promise<void>
  onSaveStatus?: (s: SaveStatus) => void
  placeholder?: string
}) {
  const [slashMenu, setSlashMenu] = useState<PopupState<SlashItem> | null>(null)
  const slashMenuRef = useRef<PopupState<SlashItem> | null>(null)
  const toolbarRef = useRef<HTMLDivElement>(null)
  const [showExtended, setShowExtended] = useState(true)

  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const onSaveRef = useRef(onSave)
  const onSaveStatusRef = useRef(onSaveStatus)
  useEffect(() => { onSaveRef.current = onSave }, [onSave])
  useEffect(() => { onSaveStatusRef.current = onSaveStatus }, [onSaveStatus])

  type PendingSave = { json: string; fn: (json: string) => Promise<void> }
  const pendingSave = useRef<PendingSave | null>(null)

  const triggerSave = useCallback((json: string) => {
    clearTimeout(saveTimer.current)
    pendingSave.current = { json, fn: onSaveRef.current }
    onSaveStatusRef.current?.('pending')
    saveTimer.current = setTimeout(async () => {
      const p = pendingSave.current
      if (!p) return
      pendingSave.current = null
      onSaveStatusRef.current?.('saving')
      try {
        await p.fn(p.json)
        onSaveStatusRef.current?.('saved')
      } catch {
        onSaveStatusRef.current?.('error')
      }
    }, 1500)
  }, [])

  const slashExtension = useRef(makeSlashCommandExtension(
    (s) => { setSlashMenu(s); slashMenuRef.current = s },
    slashMenuRef,
  )).current

  const editor = useEditor({
    extensions: [
      TabHandler,
      ListBackspaceFix,
      StarterKit.configure({ codeBlock: { languageClassPrefix: 'language-' } }),
      Underline,
      Link.configure({ openOnClick: false, autolink: true }),
      TaskList,
      TaskItem.configure({ nested: true }),
      Placeholder.configure({ placeholder }),
      Highlight.configure({ multicolor: true }),
      Typography,
      Image.configure({ allowBase64: true }),
      Superscript,
      Subscript,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      HashtagHighlight,
      slashExtension,
    ],

    editorProps: {
      handlePaste(view, event) {
        const items = Array.from(event.clipboardData?.items ?? [])
        for (const item of items) {
          if (item.type.startsWith('image/')) {
            const file = item.getAsFile()
            if (!file) continue
            event.preventDefault()
            const reader = new FileReader()
            reader.onload = () => {
              const src = reader.result as string
              const node = view.state.schema.nodes['image']?.create({ src })
              if (node) view.dispatch(view.state.tr.replaceSelectionWith(node))
            }
            reader.readAsDataURL(file)
            return true
          }
        }
        return false
      },
    },

    onUpdate: ({ editor }) => {
      triggerSave(JSON.stringify(editor.getJSON()))
    },

    content: parseContent(initialContent),
  })

  // When note changes: flush pending save for old note before switching
  useEffect(() => {
    if (!editor) return
    const p = pendingSave.current
    if (p) {
      pendingSave.current = null
      clearTimeout(saveTimer.current)
      saveTimer.current = undefined
      p.fn(p.json).catch(() => {})
    }
    editor.commands.setContent(parseContent(initialContent) as string, { emitUpdate: false })
    onSaveStatusRef.current?.('idle')
  }, [noteId]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => () => { clearTimeout(saveTimer.current) }, [])

  // Collapse extended toolbar on narrow containers
  useEffect(() => {
    const el = toolbarRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      if (el) setShowExtended(el.clientWidth >= 540)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  if (!editor) return null

  const setLink = () => {
    const prev = editor.getAttributes('link').href as string
    const url = window.prompt('URL', prev)
    if (url === null) return
    if (url === '') { editor.chain().focus().extendMarkRange('link').unsetLink().run(); return }
    editor.chain().focus().extendMarkRange('link').setLink({ href: url }).run()
  }

  const insertImageFromFile = () => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = 'image/*'
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return
      const reader = new FileReader()
      reader.onload = () => {
        editor.chain().focus().setImage({ src: reader.result as string }).run()
      }
      reader.readAsDataURL(file)
    }
    input.click()
  }

  const isListActive = editor.isActive('bulletList') || editor.isActive('orderedList') || editor.isActive('taskList')
  const headingLabel =
    editor.isActive('heading', { level: 1 }) ? 'H1' :
    editor.isActive('heading', { level: 2 }) ? 'H2' :
    editor.isActive('heading', { level: 3 }) ? 'H3' : '¶'

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Toolbar */}
      <div ref={toolbarRef} className="flex-shrink-0 border-b border-border px-2 py-1 overflow-hidden flex justify-start">
        <TooltipProvider>
          <Toolbar className="rounded-none border-0 shadow-none bg-transparent p-0 flex-nowrap overflow-hidden gap-0.5">
            {/* History */}
            <ToolbarGroup className="flex gap-0.5">
              <TB title="Undo" onAction={() => editor.chain().focus().undo().run()}><Undo2 /></TB>
              <TB title="Redo" onAction={() => editor.chain().focus().redo().run()}><Redo2 /></TB>
            </ToolbarGroup>

            <ToolbarSeparator className="mx-1" />

            {/* Text style */}
            <ToolbarGroup className="flex gap-0.5">
              <Menu>
                <MenuTrigger
                  render={
                    <ToolbarButton
                      data-pressed={editor.isActive('heading') ? '' : undefined}
                      onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
                      className="flex items-center gap-0.5 px-1.5 h-7 rounded text-muted-foreground hover:text-foreground hover:bg-accent data-[pressed]:text-foreground data-[pressed]:bg-accent transition-colors text-xs font-medium"
                    />
                  }
                >
                  <span>{headingLabel}</span><ChevronDown className="size-2.5" />
                </MenuTrigger>
                <MenuPopup align="start">
                  <MenuItem onClick={() => editor.chain().focus().setParagraph().run()}>Normal</MenuItem>
                  <MenuSeparator />
                  <MenuItem onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()}>H1 — Heading 1</MenuItem>
                  <MenuItem onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}>H2 — Heading 2</MenuItem>
                  <MenuItem onClick={() => editor.chain().focus().toggleHeading({ level: 3 }).run()}>H3 — Heading 3</MenuItem>
                </MenuPopup>
              </Menu>
            </ToolbarGroup>

            {/* List style */}
            <ToolbarGroup className="flex gap-0.5">
              <Menu>
                <MenuTrigger
                  render={
                    <ToolbarButton
                      data-pressed={isListActive ? '' : undefined}
                      onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
                      className="flex items-center gap-0.5 px-1.5 h-7 rounded text-muted-foreground hover:text-foreground hover:bg-accent data-[pressed]:text-foreground data-[pressed]:bg-accent transition-colors"
                    />
                  }
                >
                  <span className="[&>svg]:size-3.5">
                    {editor.isActive('orderedList') ? <ListOrdered /> : editor.isActive('taskList') ? <ListChecks /> : <List />}
                  </span>
                  <ChevronDown className="size-2.5" />
                </MenuTrigger>
                <MenuPopup align="start">
                  <MenuItem onClick={() => editor.chain().focus().toggleBulletList().run()}>• Bullet list</MenuItem>
                  <MenuItem onClick={() => editor.chain().focus().toggleOrderedList().run()}>1. Numbered list</MenuItem>
                  <MenuItem onClick={() => editor.chain().focus().toggleTaskList().run()}>☑ Task list</MenuItem>
                </MenuPopup>
              </Menu>
            </ToolbarGroup>

            {/* Block elements */}
            <ToolbarGroup className="flex gap-0.5">
              <TB title="Blockquote" active={editor.isActive('blockquote')} onAction={() => editor.chain().focus().toggleBlockquote().run()}><TextQuote /></TB>
              <TB title="Code block" active={editor.isActive('codeBlock')} onAction={() => editor.chain().focus().toggleCodeBlock().run()}><Code2 /></TB>
            </ToolbarGroup>

            <ToolbarSeparator className="mx-1" />

            {/* Inline formatting */}
            <ToolbarGroup className="flex gap-0.5">
              <TB title="Bold (Ctrl+B)" active={editor.isActive('bold')} onAction={() => editor.chain().focus().toggleBold().run()}><Bold /></TB>
              <TB title="Italic (Ctrl+I)" active={editor.isActive('italic')} onAction={() => editor.chain().focus().toggleItalic().run()}><Italic /></TB>
              <TB title="Strikethrough" active={editor.isActive('strike')} onAction={() => editor.chain().focus().toggleStrike().run()}><Strikethrough /></TB>
              <TB title="Underline" active={editor.isActive('underline')} onAction={() => editor.chain().focus().toggleUnderline().run()}><UnderlineIcon /></TB>
              <TB title="Inline code" active={editor.isActive('code')} onAction={() => editor.chain().focus().toggleCode().run()}><Code /></TB>
              <Popover>
                <PopoverTrigger
                  render={
                    <ToolbarButton
                      aria-label="Highlight"
                      data-pressed={editor.isActive('highlight') ? '' : undefined}
                      onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
                      className="size-7 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent data-[pressed]:text-foreground data-[pressed]:bg-accent transition-colors"
                    />
                  }
                >
                  <Highlighter className="size-3.5" />
                </PopoverTrigger>
                <PopoverPopup sideOffset={8} className="p-2">
                  <div className="flex gap-1.5 items-center">
                    <button
                      type="button"
                      title="Remove highlight"
                      onClick={() => editor.chain().focus().unsetHighlight().run()}
                      className="size-5 rounded border-2 border-border text-muted-foreground text-[10px] flex items-center justify-center"
                    >✕</button>
                    {HIGHLIGHT_COLORS.map(({ label, color }) => (
                      <button
                        key={label}
                        type="button"
                        title={label}
                        onClick={() => editor.chain().focus().setHighlight({ color }).run()}
                        style={{ background: color + '99', border: `2px solid ${color}cc` }}
                        className="size-5 rounded cursor-pointer"
                      />
                    ))}
                  </div>
                </PopoverPopup>
              </Popover>
              <TB title="Link" active={editor.isActive('link')} onAction={setLink}><LinkIcon /></TB>
            </ToolbarGroup>

            {/* Extended items */}
            {showExtended && (
              <>
                <ToolbarSeparator className="mx-1" />
                <ToolbarGroup className="flex gap-0.5">
                  <TB title="Superscript" active={editor.isActive('superscript')} onAction={() => editor.chain().focus().toggleSuperscript().run()}><SuperscriptIcon /></TB>
                  <TB title="Subscript" active={editor.isActive('subscript')} onAction={() => editor.chain().focus().toggleSubscript().run()}><SubscriptIcon /></TB>
                </ToolbarGroup>
                <ToolbarSeparator className="mx-1" />
                <ToolbarGroup className="flex gap-0.5">
                  {([
                    { align: 'left', icon: <AlignLeft />, label: 'Align left' },
                    { align: 'center', icon: <AlignCenter />, label: 'Align center' },
                    { align: 'right', icon: <AlignRight />, label: 'Align right' },
                    { align: 'justify', icon: <AlignJustify />, label: 'Justify' },
                  ] as const).map(({ align, icon, label }) => (
                    <TB key={align} title={label} active={editor.isActive({ textAlign: align })} onAction={() => editor.chain().focus().setTextAlign(align).run()}>{icon}</TB>
                  ))}
                </ToolbarGroup>
                <ToolbarSeparator className="mx-1" />
                <ToolbarGroup className="flex gap-0.5">
                  <TB title="Insert image" onAction={insertImageFromFile}><ImageIcon /></TB>
                </ToolbarGroup>
              </>
            )}

            {/* Overflow menu */}
            {!showExtended && (
              <ToolbarGroup className="flex gap-0.5">
                <Menu>
                  <MenuTrigger
                    render={
                      <ToolbarButton
                        onMouseDown={(e: React.MouseEvent) => e.preventDefault()}
                        className="size-7 flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent transition-colors"
                      />
                    }
                  >
                    <MoreHorizontal className="size-3.5" />
                  </MenuTrigger>
                  <MenuPopup align="end">
                    <MenuGroupLabel>Script</MenuGroupLabel>
                    <MenuCheckboxItem checked={editor.isActive('superscript')} onClick={() => editor.chain().focus().toggleSuperscript().run()}>Superscript</MenuCheckboxItem>
                    <MenuCheckboxItem checked={editor.isActive('subscript')} onClick={() => editor.chain().focus().toggleSubscript().run()}>Subscript</MenuCheckboxItem>
                    <MenuSeparator />
                    <MenuGroupLabel>Alignment</MenuGroupLabel>
                    <MenuCheckboxItem checked={editor.isActive({ textAlign: 'left' })} onClick={() => editor.chain().focus().setTextAlign('left').run()}>Align left</MenuCheckboxItem>
                    <MenuCheckboxItem checked={editor.isActive({ textAlign: 'center' })} onClick={() => editor.chain().focus().setTextAlign('center').run()}>Align center</MenuCheckboxItem>
                    <MenuCheckboxItem checked={editor.isActive({ textAlign: 'right' })} onClick={() => editor.chain().focus().setTextAlign('right').run()}>Align right</MenuCheckboxItem>
                    <MenuCheckboxItem checked={editor.isActive({ textAlign: 'justify' })} onClick={() => editor.chain().focus().setTextAlign('justify').run()}>Justify</MenuCheckboxItem>
                    <MenuSeparator />
                    <MenuItem onClick={insertImageFromFile}>Insert image</MenuItem>
                  </MenuPopup>
                </Menu>
              </ToolbarGroup>
            )}
          </Toolbar>
        </TooltipProvider>
      </div>

      {/* Editor scroll area */}
      <div
        className="flex-1 overflow-y-auto overflow-x-hidden cursor-text"
        onClick={() => editor.commands.focus()}
      >
        <div className="px-8 py-6 pb-16 min-h-full">
          <EditorContent editor={editor} />
        </div>
      </div>

      {/* Slash command popup */}
      {slashMenu && slashMenu.items.length > 0 && (
        <SuggestionPopup
          state={slashMenu}
          onSelect={(item) => { slashMenu.command(item); setSlashMenu(null); slashMenuRef.current = null }}
          renderItem={(item, _i, active) => (
            <div style={{
              display: 'flex', alignItems: 'center', gap: '0.65rem',
              padding: '0.4rem 0.55rem', cursor: 'pointer', borderRadius: '6px',
              background: active ? 'hsl(var(--accent))' : 'transparent',
            }}>
              <span style={{
                width: 30, height: 30, borderRadius: '6px', background: 'hsl(var(--muted))',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                fontSize: '0.7rem', fontWeight: 700, color: 'hsl(var(--muted-foreground))', flexShrink: 0,
              }}>{item.icon}</span>
              <div>
                <div style={{ fontSize: '0.84rem', fontWeight: 500, color: 'hsl(var(--foreground))' }}>{item.title}</div>
                <div style={{ fontSize: '0.72rem', color: 'hsl(var(--muted-foreground))' }}>{item.desc}</div>
              </div>
            </div>
          )}
        />
      )}
    </div>
  )
}

// ─── Snippet helper (exported for note list) ──────────────────────────────────

export function noteSnippet(content: string): string {
  if (!content || content.trim() === '') return ''
  const t = content.trimStart()
  if (t.startsWith('{')) {
    try {
      const doc = JSON.parse(content) as { content?: unknown[] }
      const texts: string[] = []
      function walk(node: unknown) {
        if (!node || typeof node !== 'object') return
        const n = node as Record<string, unknown>
        if (typeof n['text'] === 'string' && n['text']) texts.push(n['text'])
        if (Array.isArray(n['content'])) (n['content'] as unknown[]).forEach(walk)
      }
      walk(doc)
      return texts.join(' ').slice(0, 120)
    } catch { /* not json */ }
  }
  return content.replace(/\s+/g, ' ').slice(0, 120)
}

export function extractHashtags(content: string): string[] {
  if (!content) return []
  const texts: string[] = []
  const t = content.trimStart()
  if (t.startsWith('{')) {
    try {
      const doc = JSON.parse(content) as unknown
      function walk(node: unknown) {
        if (!node || typeof node !== 'object') return
        const n = node as Record<string, unknown>
        if (typeof n['text'] === 'string' && n['text']) texts.push(n['text'])
        if (Array.isArray(n['content'])) (n['content'] as unknown[]).forEach(walk)
      }
      walk(doc)
    } catch { /* not json */ }
  } else {
    texts.push(content)
  }
  const matches = texts.join(' ').match(/#(\w+)/g) ?? []
  return [...new Set(matches.map((m) => m.slice(1)))]
}
