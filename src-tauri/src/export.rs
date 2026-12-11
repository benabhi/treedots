//! Exportación de documentos a OPML, Markdown y texto plano, e importación de OPML.

use crate::model::Node;
use std::collections::HashMap;

/// Hijos ordenados de cada padre.
fn children_map(nodes: &[Node]) -> HashMap<&str, Vec<&Node>> {
    let mut map: HashMap<&str, Vec<&Node>> = HashMap::new();
    for n in nodes {
        map.entry(n.parent_id.as_str()).or_default().push(n);
    }
    for v in map.values_mut() {
        v.sort_by(|a, b| a.position.partial_cmp(&b.position).unwrap_or(std::cmp::Ordering::Equal));
    }
    map
}

fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\n', "&#10;")
}

pub fn to_opml(title: &str, root: &str, nodes: &[Node]) -> String {
    let map = children_map(nodes);
    let mut out = String::new();
    out.push_str("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<opml version=\"2.0\">\n  <head>\n");
    out.push_str(&format!("    <title>{}</title>\n  </head>\n  <body>\n", xml_escape(title)));
    fn walk(out: &mut String, map: &HashMap<&str, Vec<&Node>>, parent: &str, depth: usize) {
        if let Some(kids) = map.get(parent) {
            for n in kids {
                let pad = "  ".repeat(depth + 2);
                let mut attrs = format!("text=\"{}\"", xml_escape(&n.content));
                if !n.note.is_empty() {
                    attrs.push_str(&format!(" _note=\"{}\"", xml_escape(&n.note)));
                }
                if n.checkbox {
                    attrs.push_str(" checkbox=\"true\"");
                }
                if n.checked {
                    attrs.push_str(" complete=\"true\"");
                }
                if n.color > 0 {
                    attrs.push_str(&format!(" colorLabel=\"{}\"", n.color));
                }
                if n.heading > 0 {
                    attrs.push_str(&format!(" heading=\"{}\"", n.heading));
                }
                if map.contains_key(n.id.as_str()) {
                    out.push_str(&format!("{pad}<outline {attrs}>\n"));
                    walk(out, map, &n.id, depth + 1);
                    out.push_str(&format!("{pad}</outline>\n"));
                } else {
                    out.push_str(&format!("{pad}<outline {attrs} />\n"));
                }
            }
        }
    }
    walk(&mut out, &map, root, 0);
    out.push_str("  </body>\n</opml>\n");
    out
}

pub fn to_markdown(title: &str, root: &str, nodes: &[Node], with_title: bool) -> String {
    let map = children_map(nodes);
    let mut out = String::new();
    if with_title {
        out.push_str(&format!("# {}\n\n", title));
    }
    fn walk(out: &mut String, map: &HashMap<&str, Vec<&Node>>, parent: &str, depth: usize, numbered: bool) {
        if let Some(kids) = map.get(parent) {
            for (i, n) in kids.iter().enumerate() {
                let pad = "    ".repeat(depth);
                let bullet = if numbered { format!("{}.", i + 1) } else { "-".to_string() };
                let check = if n.checkbox || n.checked {
                    if n.checked { "[x] " } else { "[ ] " }
                } else {
                    ""
                };
                let heading = if n.heading > 0 { format!("{} ", "#".repeat(n.heading as usize)) } else { String::new() };
                let content = n.content.replace('\n', &format!("\n{pad}  "));
                out.push_str(&format!("{pad}{bullet} {check}{heading}{content}\n"));
                if !n.note.is_empty() {
                    for line in n.note.lines() {
                        out.push_str(&format!("{pad}  {line}\n"));
                    }
                }
                walk(out, map, &n.id, depth + 1, n.numbered);
            }
        }
    }
    walk(&mut out, &map, root, 0, false);
    out
}

pub fn to_text(root: &str, nodes: &[Node]) -> String {
    let map = children_map(nodes);
    let mut out = String::new();
    fn walk(out: &mut String, map: &HashMap<&str, Vec<&Node>>, parent: &str, depth: usize) {
        if let Some(kids) = map.get(parent) {
            for n in kids {
                let pad = "    ".repeat(depth);
                out.push_str(&format!("{pad}- {}\n", n.content));
                if !n.note.is_empty() {
                    for line in n.note.lines() {
                        out.push_str(&format!("{pad}  {line}\n"));
                    }
                }
                walk(out, map, &n.id, depth + 1);
            }
        }
    }
    walk(&mut out, &map, root, 0);
    out
}

/// Un ítem importado (sin ids; el frontend asigna ids al insertarlos).
#[derive(Debug, Clone, serde::Serialize)]
pub struct ImportItem {
    pub content: String,
    pub note: String,
    pub checked: bool,
    pub checkbox: bool,
    pub color: i64,
    pub heading: i64,
    pub children: Vec<ImportItem>,
}

fn xml_unescape(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(i) = rest.find('&') {
        out.push_str(&rest[..i]);
        rest = &rest[i..];
        if let Some(j) = rest.find(';') {
            let ent = &rest[1..j];
            let rep = match ent {
                "amp" => Some('&'),
                "lt" => Some('<'),
                "gt" => Some('>'),
                "quot" => Some('"'),
                "apos" => Some('\''),
                _ if ent.starts_with("#x") => u32::from_str_radix(&ent[2..], 16).ok().and_then(char::from_u32),
                _ if ent.starts_with('#') => ent[1..].parse::<u32>().ok().and_then(char::from_u32),
                _ => None,
            };
            if let Some(c) = rep {
                out.push(c);
                rest = &rest[j + 1..];
                continue;
            }
        }
        out.push('&');
        rest = &rest[1..];
    }
    out.push_str(rest);
    out
}

fn attr(tag: &str, name: &str) -> Option<String> {
    let pat = format!("{}=\"", name);
    let mut search = tag;
    loop {
        let i = search.find(&pat)?;
        // asegurar que el nombre del atributo está completo
        let ok = i == 0 || search.as_bytes()[i - 1].is_ascii_whitespace();
        let start = i + pat.len();
        if ok {
            let end = search[start..].find('"')?;
            return Some(xml_unescape(&search[start..start + end]));
        }
        search = &search[start..];
    }
}

/// Parser OPML mínimo (suficiente para Dynalist, WorkFlowy y treedots).
pub fn parse_opml(src: &str) -> Vec<ImportItem> {
    let mut stack: Vec<ImportItem> = vec![ImportItem {
        content: String::new(),
        note: String::new(),
        checked: false,
        checkbox: false,
        color: 0,
        heading: 0,
        children: vec![],
    }];
    let mut rest = src;
    while let Some(i) = rest.find('<') {
        rest = &rest[i..];
        let Some(end) = rest.find('>') else { break };
        let tag = &rest[1..end];
        rest = &rest[end + 1..];
        if tag.starts_with("outline") {
            let self_closing = tag.trim_end().ends_with('/');
            let item = ImportItem {
                content: attr(tag, "text").unwrap_or_default(),
                note: attr(tag, "_note").unwrap_or_default(),
                checked: attr(tag, "complete").map(|v| v == "true").unwrap_or(false),
                checkbox: attr(tag, "checkbox").map(|v| v == "true").unwrap_or(false),
                color: attr(tag, "colorLabel").and_then(|v| v.parse().ok()).unwrap_or(0),
                heading: attr(tag, "heading").and_then(|v| v.parse().ok()).unwrap_or(0),
                children: vec![],
            };
            if self_closing {
                stack.last_mut().unwrap().children.push(item);
            } else {
                stack.push(item);
            }
        } else if tag.starts_with("/outline") && stack.len() > 1 {
            let done = stack.pop().unwrap();
            stack.last_mut().unwrap().children.push(done);
        }
    }
    while stack.len() > 1 {
        let done = stack.pop().unwrap();
        stack.last_mut().unwrap().children.push(done);
    }
    stack.pop().unwrap().children
}

/// Importa texto con viñetas / sangría (Markdown simple o texto plano).
pub fn parse_indented(src: &str) -> Vec<ImportItem> {
    struct Flat {
        indent: usize,
        item: ImportItem,
    }
    let mut flat: Vec<Flat> = vec![];
    for raw in src.lines() {
        if raw.trim().is_empty() {
            continue;
        }
        let expanded = raw.replace('\t', "    ");
        let indent = expanded.len() - expanded.trim_start().len();
        let mut text = expanded.trim_start().to_string();
        let mut is_item = false;
        for p in ["- ", "* ", "+ "] {
            if let Some(t) = text.strip_prefix(p) {
                text = t.to_string();
                is_item = true;
                break;
            }
        }
        if !is_item {
            if let Some(dot) = text.find(". ") {
                if dot > 0 && text[..dot].chars().all(|c| c.is_ascii_digit()) {
                    text = text[dot + 2..].to_string();
                    is_item = true;
                }
            }
        }
        // Línea sin viñeta más indentada que el ítem anterior: es nota.
        if !is_item {
            if let Some(last) = flat.last_mut() {
                if indent > last.indent {
                    if !last.item.note.is_empty() {
                        last.item.note.push('\n');
                    }
                    last.item.note.push_str(&text);
                    continue;
                }
            }
        }
        let (mut checkbox, mut checked) = (false, false);
        if let Some(t) = text.strip_prefix("[ ] ") {
            text = t.to_string();
            checkbox = true;
        } else if let Some(t) = text.strip_prefix("[x] ").or_else(|| text.strip_prefix("[X] ")) {
            text = t.to_string();
            checkbox = true;
            checked = true;
        }
        flat.push(Flat {
            indent,
            item: ImportItem { content: text, note: String::new(), checked, checkbox, color: 0, heading: 0, children: vec![] },
        });
    }
    // Reconstruir árbol por sangría.
    let mut roots: Vec<ImportItem> = vec![];
    let mut stack: Vec<(usize, ImportItem)> = vec![];
    fn pop_into(stack: &mut Vec<(usize, ImportItem)>, roots: &mut Vec<ImportItem>) {
        let (_, item) = stack.pop().unwrap();
        if let Some((_, parent)) = stack.last_mut() {
            parent.children.push(item);
        } else {
            roots.push(item);
        }
    }
    for f in flat {
        while let Some((ind, _)) = stack.last() {
            if *ind >= f.indent {
                pop_into(&mut stack, &mut roots);
            } else {
                break;
            }
        }
        stack.push((f.indent, f.item));
    }
    while !stack.is_empty() {
        pop_into(&mut stack, &mut roots);
    }
    roots
}

#[cfg(test)]
mod tests {
    use super::*;

    fn node(id: &str, parent: &str, pos: f64, content: &str) -> Node {
        Node {
            id: id.into(),
            doc_id: "d".into(),
            parent_id: parent.into(),
            position: pos,
            content: content.into(),
            note: String::new(),
            checked: false,
            checkbox: false,
            color: 0,
            heading: 0,
            collapsed: false,
            numbered: false,
            mirror: String::new(),
            extra: String::new(),
            created: 0,
            modified: 0,
        }
    }

    #[test]
    fn opml_roundtrip() {
        let nodes = vec![node("a", "d", 1.0, "Uno & <dos>"), node("b", "a", 1.0, "Hijo \"x\""), node("c", "d", 2.0, "Tres")];
        let opml = to_opml("Doc", "d", &nodes);
        let items = parse_opml(&opml);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].content, "Uno & <dos>");
        assert_eq!(items[0].children[0].content, "Hijo \"x\"");
        assert_eq!(items[1].content, "Tres");
    }

    #[test]
    fn markdown_export_and_import() {
        let nodes = vec![node("a", "d", 1.0, "Uno"), node("b", "a", 1.0, "Hijo"), node("c", "d", 2.0, "Tres")];
        let md = to_markdown("Doc", "d", &nodes, false);
        assert_eq!(md, "- Uno\n    - Hijo\n- Tres\n");
        let items = parse_indented(&md);
        assert_eq!(items.len(), 2);
        assert_eq!(items[0].children[0].content, "Hijo");
    }
}
