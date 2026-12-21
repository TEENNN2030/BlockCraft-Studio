import { describe, expect, it } from "vitest";
import {
  ITEM_TEMPLATES,
  createEmptyAddonProject,
  createItemFromTemplate,
  parseItemDocument,
  validateProject,
} from "../src/index.js";

describe("Item templates", () => {
  it("creates valid items for every built-in template", () => {
    const vfs = createEmptyAddonProject({
      name: "Template Test Pack",
      description: "Verify all templates",
      namespace: "tpl",
    });

    for (const template of ITEM_TEMPLATES) {
      const created = createItemFromTemplate(vfs, {
        templateId: template.id,
        namespace: "tpl",
        id: `test_${template.id}`,
        displayNameZh: template.name,
      });

      const parsed = parseItemDocument(vfs, created.itemPath);
      expect(parsed.ok).toBe(true);
      if (parsed.ok) {
        for (const compId of Object.keys(template.presetComponents)) {
          expect(parsed.doc.components[compId]).toBeDefined();
        }
        if (template.id === "skill_gadget") {
          expect(parsed.doc.components["minecraft:cooldown"]).toEqual({
            category: "tpl_test_skill_gadget",
            duration: 5,
          });
        }
      }
    }

    const result = validateProject(vfs);
    expect(result.valid).toBe(true);
    expect(result.issues).toHaveLength(0);
  });
});
