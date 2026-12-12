function chunks(text, size = 1600) {
  const value = String(text || '')
  return Array.from({ length: Math.ceil(value.length / size) }, (_, i) => value.slice(i * size, (i + 1) * size))
}
function pieces(block) {
  if (block.type === 'text') return chunks(block.text).map(text => ({ ...block, text }))
  if (block.type === 'fields') return block.rows.flatMap(row => chunks(row.value, 1200).map(value => ({ type: 'fields', rows: [{ label: row.label, value }] })))
  if (block.type === 'table' && Math.max(block.headers.length, ...block.rows.map(row => row.length)) > 4) {
    const count = Math.max(block.headers.length, ...block.rows.map(row => row.length))
    const tables = []
    for (let start = 1; start < count; start += 3) {
      tables.push({ ...block, headers: [block.headers[0] || '', ...block.headers.slice(start, start + 3)], rows: block.rows.map(row => [row[0] || '', ...row.slice(start, start + 3)]) })
    }
    return tables.flatMap(pieces)
  }
  if (block.type === 'table') return block.rows.flatMap(row => {
    const cells = row.map(cell => chunks(cell, 500))
    return Array.from({ length: Math.max(1, ...cells.map(cell => cell.length)) }, (_, i) => ({ ...block, rows: [cells.map(cell => cell[i] || '')] }))
  })
  if (block.type === 'materials') return Array.from({ length: Math.ceil(block.items.length / 8) }, (_, i) => ({ ...block, items: block.items.slice(i * 8, i * 8 + 8) }))
  return [block]
}
function cost(block) {
  if (block.type === 'image') return 600
  if (block.type === 'materials') return 150 * Math.ceil(block.items.length / 4)
  if (block.type === 'fields') return block.rows.reduce((n, row) => n + 42 + Math.ceil(String(row.value).length / 28) * 25, 0)
  if (block.type === 'table') return 100 + block.rows.reduce((n, row) => n + Math.max(0, ...row.map(cell => Math.ceil(String(cell).length / Math.max(8, 50 / row.length)) * 30)), 0)
  return 40 + Math.ceil(String(block.text || '').length / 35) * 30 + (String(block.text || '').match(/\n/g) || []).length * 22
}
export function paginateWiki(view) {
  if (view.layout === 'weapon' || view.layout === 'artifact') return [{ ...view, pageNumber: 1, pageTotal: 1, firstPage: true }]
  const pages = []
  let sections = [], used = 0
  const flush = () => { if (sections.length) pages.push({ ...view, sections }); sections = []; used = 0 }
  for (const section of view.sections) {
    const blocks = section.blocks.flatMap(pieces)
    const sectionCost = blocks.reduce((sum, block) => sum + cost(block), 70)
    if (sectionCost <= 3000 && used + sectionCost > 3000) flush()
    for (const block of blocks) {
      const size = cost(block)
      if (used + size > 3000) flush()
      let target = sections[sections.length - 1]
      if (!target || target.title !== section.title) { target = { title: section.title, blocks: [] }; sections.push(target); used += 70 }
      const previous = target.blocks[target.blocks.length - 1]
      if (block.type === 'fields' && previous?.type === 'fields') previous.rows.push(...block.rows)
      else if (block.type === 'table' && previous?.type === 'table' && JSON.stringify(previous.headers) === JSON.stringify(block.headers)) previous.rows.push(...block.rows)
      else target.blocks.push(block)
      used += size
    }
  }
  flush()
  if (!pages.length) pages.push({ ...view, sections: [] })
  return pages.map((page, i) => ({ ...page, pageNumber: i + 1, pageTotal: pages.length, hero: i === 0 ? view.hero : '', firstPage: i === 0 }))
}
