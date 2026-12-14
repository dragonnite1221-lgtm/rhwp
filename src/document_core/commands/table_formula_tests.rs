use crate::document_core::DocumentCore;
use crate::model::control::Control;
use crate::model::paragraph::Paragraph;
use crate::model::document::Section;
use crate::model::table::{Cell, Table};

fn core_with_table(merged: bool) -> DocumentCore {
    let mut core = DocumentCore::new_empty();
    core.batch_mode = true;
    let mut table = Table { row_count: 2, col_count: 2, ..Default::default() };
    for (row, col, text) in [(0, 0, "11"), (0, 1, "12"), (1, 0, "21"), (1, 1, "22")] {
        if merged && row == 0 && col == 1 { continue; }
        let mut cell = Cell::new_empty(col, row, 7200, 3600, 0);
        if merged && row == 0 { cell.col_span = 2; }
        cell.paragraphs[0].insert_text_at(0, text);
        table.cells.push(cell);
    }
    table.rebuild_grid();
    let mut parent = Paragraph::new_empty();
    parent.controls.push(Control::Table(Box::new(table)));
    core.document.sections.push(Section { paragraphs: vec![parent], ..Default::default() });
    core.composed.push(Vec::new()); // keep one composed slot per section for write recomposition
    core
}

fn table(core: &DocumentCore) -> &Table {
    match &core.document.sections[0].paragraphs[0].controls[0] {
        Control::Table(table) => table,
        _ => panic!("missing table"),
    }
}

#[test]
fn formula_rejects_invalid_target_and_reference_without_mutation() {
    let mut core = core_with_table(false);
    for (row, col, formula) in [(0, 2, "=7"), (2, 0, "=7"), (0, 0, "=C1"), (0, 0, "=SUM(A1:C1)")] {
        assert!(core.evaluate_table_formula(0, 0, 0, row, col, formula, true).is_err());
        assert_eq!(table(&core).cells.iter().map(|c| c.paragraphs[0].text.as_str()).collect::<Vec<_>>(),
                   vec!["11", "12", "21", "22"]);
    }
}

#[test]
fn formula_targets_merged_anchor_without_flattening_storage() {
    let mut core = core_with_table(true);
    core.evaluate_table_formula(0, 0, 0, 1, 0, "=7", true).unwrap();
    assert_eq!(table(&core).cells[1].paragraphs[0].text, "7");
    assert_eq!(table(&core).cells[2].paragraphs[0].text, "22");
    core.evaluate_table_formula(0, 0, 0, 1, 1, "=8", true).unwrap();
    assert_eq!(table(&core).cells[2].paragraphs[0].text, "8");
    assert_eq!(table(&core).cells[0].paragraphs[0].text, "11");
}

#[test]
fn formula_references_read_merged_table_cells_by_grid_position() {
    let mut core = core_with_table(true);
    // Storage is [A1:B1 merged = 11, A2 = 21, B2 = 22]; row-major indexing would miss B2.
    let result = core.evaluate_table_formula(0, 0, 0, 1, 0, "=B2", false).unwrap();
    assert!(result.contains("\"result\":22"), "{result}");
    // The merged A1:B1 value is counted once, at its anchor.
    let result = core.evaluate_table_formula(0, 0, 0, 1, 0, "=SUM(A1:B1)", false).unwrap();
    assert!(result.contains("\"result\":11"), "{result}");
}

#[test]
fn formatted_formula_writes_final_text_once_and_remains_readable() {
    let mut core = core_with_table(true);
    let write = |core: &mut DocumentCore, expr: &str, digits, grouping| {
        core.evaluate_table_formula_formatted(0, 0, 0, 1, 1, expr, true, digits, grouping)
    };
    write(&mut core, "=12345", None, true).unwrap();
    assert_eq!(table(&core).cells[2].paragraphs[0].text, "12,345");
    assert_eq!(table(&core).cells[1].paragraphs[0].text, "21");
    let lookup = core.evaluate_table_formula(0, 0, 0, 1, 0, "=B2+1", false).unwrap();
    assert!(lookup.contains("\"result\":12346"), "{lookup}");
    write(&mut core, "=-12345.5", Some(2), true).unwrap();
    assert_eq!(table(&core).cells[2].paragraphs[0].text, "-12,345.50");
    write(&mut core, "=12345.5", Some(1), false).unwrap();
    assert_eq!(table(&core).cells[2].paragraphs[0].text, "12345.5");
    assert!(write(&mut core, "=3", Some(3), true).is_err());
    assert!(write(&mut core, "=C1", None, true).is_err());
    assert_eq!(table(&core).cells[2].paragraphs[0].text, "12345.5");
}

#[test]
fn formula_write_invalidates_table_measurement_and_reflows_cell() {
    let mut core = core_with_table(false);
    if let Control::Table(t) = &mut core.document.sections[0].paragraphs[0].controls[0] {
        t.dirty = false;
        t.cells[3].paragraphs[0].line_segs.clear();
    }
    core.evaluate_table_formula_formatted(0, 0, 0, 1, 1, "=123456789012345", true, None, true).unwrap();
    let table = table(&core);
    assert!(table.dirty, "a written result must invalidate cached table measurements");
    let para = &table.cells[3].paragraphs[0];
    assert_eq!(para.text, "123,456,789,012,345");
    // 19 characters do not fit in the 1-inch cell: reflow must wrap them.
    assert!(para.line_segs.len() > 1, "the written cell paragraph must be reflowed to the cell width");
}

#[test]
fn formula_validation_without_write_keeps_table_measurement() {
    let mut core = core_with_table(false);
    if let Control::Table(t) = &mut core.document.sections[0].paragraphs[0].controls[0] {
        t.dirty = false;
    }
    core.evaluate_table_formula(0, 0, 0, 1, 1, "=A1+B1", false).unwrap();
    assert!(!table(&core).dirty);
}

fn composed_text(para: &Paragraph) -> String {
    crate::renderer::composer::compose_paragraph(para)
        .lines
        .iter()
        .flat_map(|line| line.runs.iter().map(|run| run.text.as_str()))
        .collect()
}

#[test]
fn formula_write_updates_char_count_so_the_whole_result_renders() {
    let mut core = core_with_table(false);
    // Longer than the previous "22" (char_count 3): a stale count truncates the render.
    core.evaluate_table_formula_formatted(0, 0, 0, 1, 1, "=12345", true, None, true).unwrap();
    let para = &table(&core).cells[3].paragraphs[0];
    assert_eq!(para.char_count, 7);
    assert_eq!(composed_text(para), "12,345");
}

#[test]
fn formula_write_with_wrapped_result_paginates_without_panicking() {
    let mut core = core_with_table(false);
    core.batch_mode = false;
    core.evaluate_table_formula_formatted(0, 0, 0, 1, 1, "=123456789012345", true, None, true).unwrap();
    let para = &table(&core).cells[3].paragraphs[0];
    assert!(para.line_segs.len() > 1, "the result must wrap for this test to cover multi-line cells");
    assert_eq!(composed_text(para), "123,456,789,012,345");
}

#[test]
fn formatted_formula_rounds_exact_halves_away_from_zero() {
    let mut core = core_with_table(false);
    // Exact binary ties: Rust's `{:.N}` would give "2", "0.12", "-0.12", "0.4" and "1,234,568".
    for (expr, digits, expected) in [
        ("=5/2", 0, "3"),
        ("=-5/2", 0, "-3"),
        ("=1/8", 2, "0.13"),
        ("=-1/8", 2, "-0.13"),
        ("=0.25", 1, "0.3"),
        ("=0.375", 2, "0.38"),
        ("=2469135/2", 0, "1,234,568"),
        // Not exact ties in binary: keep the correctly rounded standard result.
        ("=1.005", 2, "1.00"),
        ("=2.675", 2, "2.67"),
        ("=7/3", 2, "2.33"),
    ] {
        core.evaluate_table_formula_formatted(0, 0, 0, 1, 1, expr, true, Some(digits), true).unwrap();
        assert_eq!(table(&core).cells[3].paragraphs[0].text, expected, "{expr} with {digits} digits");
    }
}

#[test]
fn formula_response_is_valid_json_when_formula_has_control_characters() {
    let mut core = core_with_table(false);
    let response = core.evaluate_table_formula_formatted(0, 0, 0, 1, 1, "=A1+\tB1\r\n+1", true, None, false).unwrap();
    let parsed: serde_json::Value = serde_json::from_str(&response).expect("response must be valid JSON");
    assert_eq!(parsed["formula"], "=A1+\tB1\r\n+1");
    assert_eq!(parsed["result"], 24.0);
}
