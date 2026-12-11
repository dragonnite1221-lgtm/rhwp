use rhwp::model::control::Control;
use rhwp::model::page::{ColumnDef, ColumnType};
use rhwp::wasm_api::HwpDocument;
use rhwp::{parse_document, serialize_document, DocumentCore};

fn editable_template() -> DocumentCore {
    let mut doc = DocumentCore::new_empty();
    doc.create_blank_document_native().unwrap();
    doc
}

fn saved_columns(doc: &DocumentCore) -> ColumnDef {
    let bytes = doc.export_hwp_native().unwrap();
    let reopened = parse_document(&bytes).unwrap();
    HwpDocument::find_initial_column_def(&reopened.sections[0].paragraphs)
}

#[test]
fn saves_changed_column_count_type_and_spacing() {
    let mut doc = editable_template();
    doc.set_column_def_native(0, 3, 2, true, 2288).unwrap();

    let saved = saved_columns(&doc);
    assert_eq!(saved.column_count, 3);
    assert_eq!(saved.column_type, ColumnType::Parallel);
    assert!(saved.same_width);
    assert_eq!(saved.spacing, 2288);
}

#[test]
fn preserves_unedited_column_attribute_bits() {
    let bytes = editable_template().export_hwp_native().unwrap();
    let mut parsed = parse_document(&bytes).unwrap();
    const ORIGINAL_UNEDITED_BITS: u16 = 0x8400;
    let original = parsed.sections[0].paragraphs.iter_mut()
        .flat_map(|p| p.controls.iter_mut())
        .find_map(|control| match control {
            Control::ColumnDef(value) => Some(value),
            _ => None,
        }).expect("template has an initial column control");
    original.raw_attr |= ORIGINAL_UNEDITED_BITS;
    parsed.sections[0].raw_stream = None;

    let bytes = serialize_document(&parsed).unwrap();
    let mut doc = DocumentCore::from_bytes(&bytes).unwrap();
    doc.set_column_def_native(0, 2, 0, true, 0).unwrap();

    let saved = saved_columns(&doc);
    assert_eq!(saved.column_count, 2);
    assert_eq!(saved.raw_attr & ORIGINAL_UNEDITED_BITS, ORIGINAL_UNEDITED_BITS);
}

#[test]
fn rejects_unrepresentable_column_counts_without_changing_document() {
    let mut doc = editable_template();
    doc.set_column_def_native(0, 3, 2, true, 2288).unwrap();
    let original = saved_columns(&doc);

    for count in [0, 256, 257, u16::MAX] {
        assert!(doc.set_column_def_native(0, count, 0, true, 400).is_err(), "count={count}");
        let saved = saved_columns(&doc);
        assert_eq!(saved.column_count, original.column_count);
        assert_eq!(saved.column_type, original.column_type);
        assert_eq!(saved.spacing, original.spacing);
        assert_eq!(saved.raw_attr, original.raw_attr);
    }
}

#[test]
fn rejects_missing_unequal_column_widths_before_changing_binary_document() {
    let mut doc = editable_template();
    doc.set_column_def_native(0, 2, 0, true, 300).unwrap();
    let before = doc.export_hwp_native().unwrap();

    assert!(doc.set_column_def_native(0, 3, 2, false, 400).is_err());
    assert_eq!(doc.export_hwp_native().unwrap(), before);
}

#[test]
fn preserves_existing_unequal_widths_but_rejects_changing_their_count() {
    let bytes = editable_template().export_hwp_native().unwrap();
    let mut parsed = parse_document(&bytes).unwrap();
    let original = parsed.sections[0].paragraphs.iter_mut()
        .flat_map(|p| p.controls.iter_mut())
        .find_map(|control| match control {
            Control::ColumnDef(value) => Some(value),
            _ => None,
        }).expect("template has an initial column control");
    original.column_count = 2;
    original.same_width = false;
    original.widths = vec![12000, 20000];
    original.gaps = vec![768, 0];
    original.raw_attr = 2 << 2;
    parsed.sections[0].raw_stream = None;

    let bytes = serialize_document(&parsed).unwrap();
    let mut doc = DocumentCore::from_bytes(&bytes).unwrap();
    let before = doc.export_hwp_native().unwrap();
    assert!(doc.set_column_def_native(0, 3, 0, false, 300).is_err());
    assert_eq!(doc.export_hwp_native().unwrap(), before);

    doc.set_column_def_native(0, 2, 2, false, 300).unwrap();
    let saved = saved_columns(&doc);
    assert_eq!(saved.column_count, 2);
    assert_eq!(saved.column_type, ColumnType::Parallel);
    assert!(!saved.same_width);
    assert_eq!(saved.widths, [12000, 20000]);
    assert_eq!(saved.gaps, [768, 0]);
}
