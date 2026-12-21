import {
  PLACEHOLDER_PNG_BASE64,
  type ItemTemplateId,
  type RegisteredItemSummary,
} from "@mc-studio/bedrock";

// Small UI illustrations for templates and items without a custom texture.
function draw(rows: string, palette: string) {
  const [h, s, d] = palette.split(" ");
  const colors = { o: "202036", g: "eeb85c", b: "874e39", w: "fff8e3", h, s, d };
  return (
    <svg aria-hidden="true" viewBox="0 0 15 15" className="size-full" shapeRendering="crispEdges">
      {Object.entries(colors).map(([key, color]) => {
        let path = "";
        rows.split("/").forEach((row, y) => {
          for (let x = 0; x < row.length; x++) {
            if (row[x] === key) path += `M${x} ${y}h1v1h-1z`;
          }
        });
        return <path key={key} fill={`#${color}`} d={path} />;
      })}
    </svg>
  );
}

const illustrations = {
  weapon_sword: draw(
    "............ooo/...........ohso/..........ohsdo/.........ohsdo/........ohsdo/.......ohsdo/..oo..ohsdo/..ogoohsdo/...ogosdo/....ogoo/...obogo/..obo.ogo/.obo...oo/ogo/oo",
    "ff9e98 f04c58 9b233e",
  ),
  food_consumable: draw(
    ".......oo....oo/......obo.oooso/......oboohsso/.......oossoo/...oooo.oooo/..ohhhhoohhho/.ohwhhhsshhsso/ohwhhsssssssddo/ohhhssssssssddo/ohssssssssssddo/.osssssssssddo/.ossssssssdddo/..osssdddsddo/...oddo.oodo/....oo...oo",
    "ffe5a5 f7aa33 c96627",
  ),
  armor_piece: draw(
    "..ooo.....ooo/.ohsso...ohsso/ohhsssoooohssdo/ohwhsshhswhssdo/ohhssshhhssdddo/ossdsssssssdddo/oooosssgsssdooo/...ohsgwgssdo/...ohssgssddo/...ohssssdddo/...osdddddddo/...oggggggggo/....oooooooo",
    "d2c8ff 907ce2 5b419d",
  ),
  skill_gadget: draw(
    "......ooo/.....ohsdo/....ohwhsdo/...ohwhssddo/..ohhssssdddo/..ohhssssdddo/.oohhsssdddgoo/.ogohssdddoggo/..ogogggggogo/...ogghhhggo/....oogbgoo/......obo/......ogo/.....ogbgo/......ooo",
    "d1deec 8394a7 465769",
  ),
  fuel_material: draw(
    ".....oooooo/...oohhhssoo/..ohhhhhsssdo/.ohhwhsssssddo/.ohwhsssssdddo/ossssssdddddddo/odddddddddddddo/.odssssssssddo/.odswhsssssddo/..odswhsssddo/...odshssddo/....odssddo/.....odddo/......ooo",
    "a4f4ff 42b6e3 2965ba",
  ),
  blank_item: draw(
    "......ooo/.....ohhso/....ohwhsso/...ohwhsssdo/..ohhhssssddo/.ohhssssssdddo/ohhssssssssdddo/osssssssssddddo/odsssssssdddddo/oodddddddddddoo/oddoodddooddddo/oddddoooodddddo/.oodddddddddoo/...oodddddoo/.....ooooo",
    "9ddbd9 51959b 365866",
  ),
};

function getIllustration(components: RegisteredItemSummary["components"]): ItemTemplateId {
  if ("minecraft:wearable" in components) return "armor_piece";
  if ("minecraft:food" in components) return "food_consumable";
  if ("minecraft:damage" in components) return "weapon_sword";
  if ("minecraft:cooldown" in components) return "skill_gadget";
  if ("minecraft:fuel" in components) return "fuel_material";
  return "blank_item";
}

/** Picks the fallback pixel illustration for an item without a custom texture. */
export function itemIllustrationId(
  components: RegisteredItemSummary["components"],
): ItemTemplateId {
  return getIllustration(components);
}

export function TemplateArt({ id }: { id: ItemTemplateId }) {
  return illustrations[id];
}

export function ItemArt({ item }: { item: RegisteredItemSummary }) {
  const hasTexture = item.iconBase64 && item.iconBase64 !== PLACEHOLDER_PNG_BASE64;
  const kind = getIllustration(item.components);
  return (
    <span className="item-art" data-kind={kind}>
      <span className="size-14 drop-shadow-[0_4px_0_rgb(0_0_0/0.18)] sm:size-20">
        {hasTexture ? (
          <img
            src={`data:image/png;base64,${item.iconBase64}`}
            alt=""
            className="size-full object-contain [image-rendering:pixelated]"
          />
        ) : (
          illustrations[kind]
        )}
      </span>
      {!hasTexture && !item.parseError && (
        <span className="absolute right-2 bottom-1.5 text-[11px] text-zinc-400">
          {item.iconBase64 ? "默认图示" : "缺少贴图"}
        </span>
      )}
    </span>
  );
}
