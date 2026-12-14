import { Extension, Mark, mergeAttributes } from "@tiptap/core";
import Image from "@tiptap/extension-image";

/** Inline anchor of an agent discussion thread. */
export const CommentMark = Mark.create({
  name: "kbComment",
  inclusive: false,
  excludes: "",
  addAttributes() {
    return {
      threadId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-comment-id"),
        renderHTML: (attrs) => (attrs.threadId ? { "data-comment-id": attrs.threadId } : {}),
      },
    };
  },
  parseHTML() {
    return [{ tag: "span[data-comment-id]" }];
  },
  renderHTML({ HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { class: "kb-comment-mark" }), 0];
  },
  addCommands() {
    return {
      setKbComment:
        (threadId) =>
        ({ commands }) =>
          commands.setMark(this.name, { threadId }),
      removeKbComment:
        (threadId) =>
        ({ tr, state, dispatch }) => {
          const type = state.schema.marks[this.name];
          let found = false;
          state.doc.descendants((node, pos) => {
            node.marks.forEach((mark) => {
              if (mark.type === type && mark.attrs.threadId === threadId) {
                found = true;
                tr.removeMark(pos, pos + node.nodeSize, mark);
              }
            });
          });
          if (found && dispatch) dispatch(tr);
          return found;
        },
    };
  },
});

/** Images with a light caption-less, centred style; keeps the stored URL as-is. */
export const KbImage = Image.extend({
  draggable: true,
  addAttributes() {
    return {
      ...this.parent?.(),
      width: { default: null },
    };
  },
}).configure({ inline: false, allowBase64: false });

/** Keyboard shortcuts specific to the knowledge base editor. */
export const KbShortcuts = Extension.create({
  name: "kbShortcuts",
  addOptions() {
    return { onComment: null };
  },
  addKeyboardShortcuts() {
    return {
      "Mod-Alt-m": () => {
        this.options.onComment?.();
        return true;
      },
    };
  },
});
