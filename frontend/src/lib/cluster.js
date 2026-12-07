// Screen-space clustering. Items are bucketed in a grid, then groups whose centres are closer than
// `0.6 × cell` are merged, so neighbouring cells never draw overlapping bubbles or pins.
// `project` maps an item to {x, y} pixels at the current zoom (Leaflet: map.project(latlng, zoom)).
export function clusterPoints(items, project, cell = 56) {
  const grid = new Map();
  for (const item of items) {
    const { x, y } = project(item);
    const key = `${Math.floor(x / cell)}:${Math.floor(y / cell)}`;
    const group = grid.get(key);
    if (group) group.push({ item, x, y });
    else grid.set(key, [{ item, x, y }]);
  }
  const centre = (members) => ({
    x: members.reduce((s, m) => s + m.x, 0) / members.length,
    y: members.reduce((s, m) => s + m.y, 0) / members.length,
  });
  let groups = [...grid.values()].map((members) => ({ members, ...centre(members) }));
  const near = cell * 0.6;
  for (let merged = true; merged; ) {
    merged = false;
    for (let i = 0; i < groups.length && !merged; i++)
      for (let j = i + 1; j < groups.length && !merged; j++)
        if (Math.hypot(groups[i].x - groups[j].x, groups[i].y - groups[j].y) < near) {
          const members = groups[i].members.concat(groups[j].members);
          groups = groups.filter((_, k) => k !== i && k !== j);
          groups.push({ members, ...centre(members) });
          merged = true;
        }
  }
  return groups.map((g) => g.members.map((m) => m.item));
}
