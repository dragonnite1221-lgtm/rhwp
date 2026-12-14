//! 표 계산식 실행 및 대상 셀 검증

use crate::model::control::Control;
use crate::document_core::DocumentCore;
use crate::error::HwpError;

impl DocumentCore {
    /// 표 셀에서 계산식을 실행하고 결과를 반환한다.
    ///
    /// # Arguments
    /// * `section_idx` - 구역 인덱스
    /// * `parent_para_idx` - 표가 포함된 문단 인덱스
    /// * `control_idx` - 표 컨트롤 인덱스
    /// * `target_row` - 계산식이 입력될 셀 행 (0-based)
    /// * `target_col` - 계산식이 입력될 셀 열 (0-based)
    /// * `formula` - 계산식 문자열 (예: "=SUM(A1:A5)")
    /// * `write_result` - true이면 결과를 셀에 기록
    pub fn evaluate_table_formula(
        &mut self,
        section_idx: usize,
        parent_para_idx: usize,
        control_idx: usize,
        target_row: usize,
        target_col: usize,
        formula: &str,
        write_result: bool,
    ) -> Result<String, HwpError> {
        self.evaluate_table_formula_formatted(
            section_idx, parent_para_idx, control_idx, target_row, target_col,
            formula, write_result, None, false,
        )
    }

    pub(crate) fn evaluate_table_formula_formatted(
        &mut self,
        section_idx: usize,
        parent_para_idx: usize,
        control_idx: usize,
        target_row: usize,
        target_col: usize,
        formula: &str,
        write_result: bool,
        decimals: Option<u8>,
        group_thousands: bool,
    ) -> Result<String, HwpError> {
        if decimals.is_some_and(|digits| digits > 2) {
            return Err(HwpError::RenderError("지원하지 않는 소수 자릿수".into()));
        }
        // 표 가져오기
        let section = self.document.sections.get(section_idx)
            .ok_or_else(|| HwpError::RenderError("구역 초과".into()))?;
        let para = section.paragraphs.get(parent_para_idx)
            .ok_or_else(|| HwpError::RenderError("문단 초과".into()))?;
        let table = match para.controls.get(control_idx) {
            Some(Control::Table(t)) => t,
            _ => return Err(HwpError::RenderError("표 컨트롤이 아님".into())),
        };

        let row_count = table.row_count as usize;
        let col_count = table.col_count as usize;

        if target_row >= row_count || target_col >= col_count {
            return Err(HwpError::RenderError("대상 셀이 표 범위를 벗어남".into()));
        }
        let cell_idx = table.cell_index_at(target_row as u16, target_col as u16)
            .ok_or_else(|| HwpError::RenderError("대상 셀이 없음".into()))?;

        // 셀 값 조회 함수: 셀의 첫 문단 텍스트를 숫자로 파싱.
        // 병합 표에서는 저장 순서가 행 우선 격자와 다르므로 격자로 셀을 찾고,
        // 병합 영역은 시작 셀 좌표에서만 값을 읽어 중복 합산하지 않는다.
        let get_cell = |col: usize, row: usize| -> Option<f64> {
            if row >= row_count || col >= col_count { return None; }
            table.cell_at(row as u16, col as u16)
                .filter(|cell| usize::from(cell.row) == row && usize::from(cell.col) == col)
                .and_then(|cell| cell.paragraphs.first())
                .and_then(|p| parse_cell_number(&p.text))
        };

        let ctx = crate::document_core::table_calc::TableContext {
            row_count,
            col_count,
            current_row: target_row,
            current_col: target_col,
        };

        let result = crate::document_core::table_calc::evaluate_formula(formula, &ctx, &get_cell)
            .map_err(|e| HwpError::RenderError(format!("계산식 오류: {}", e)))?;

        if !result.is_finite() {
            return Err(HwpError::RenderError("계산식 결과가 유한한 숫자가 아닙니다.".into()));
        }

        // 결과를 셀에 기록
        if write_result {
            let section_mut = self.document.sections.get_mut(section_idx).unwrap();
            let para_mut = section_mut.paragraphs.get_mut(parent_para_idx).unwrap();
            let mut wrote = false;
            if let Some(Control::Table(ref mut t)) = para_mut.controls.get_mut(control_idx) {
                if let Some(cell) = t.cells.get_mut(cell_idx) {
                    if let Some(cell_para) = cell.paragraphs.first_mut() {
                        cell_para.text = display_number(result, decimals, group_thousands);
                        let new_len = cell_para.text.chars().count();
                        cell_para.char_offsets = (0..new_len).map(|i| i as u32).collect();
                        // 결과는 ASCII 문자열이므로 UTF-16 길이 = 문자 수, +1은 문단 끝 마커.
                        // 갱신하지 않으면 마지막 줄 범위가 이전 길이로 잘리거나 역전된다.
                        cell_para.char_count = new_len as u32 + 1;
                        wrote = true;
                    }
                }
                // 셀 내용이 바뀌었으므로 캐시된 표 측정을 무효화한다 (높이/쪽 나눔 재계산).
                t.dirty = true;
            }
            if wrote {
                // 셀 폭 기준으로 결과 문단을 다시 줄바꿈한다.
                self.reflow_cell_paragraph(section_idx, parent_para_idx, control_idx, cell_idx, 0);
            }
            // raw_stream 무효화
            if let Some(sec) = self.document.sections.get_mut(section_idx) {
                sec.raw_stream = None;
            }
            self.recompose_section(section_idx);
            self.paginate_if_needed();
        }

        Ok(format!("{{\"ok\":true,\"result\":{},\"formula\":{}}}", result, json_escape(formula)))
    }
}

fn display_number(value: f64, decimals: Option<u8>, group_thousands: bool) -> String {
    let text = match decimals {
        Some(digits) => format_fixed_half_away_from_zero(value, digits),
        None if value == value.trunc() && value.abs() < 1e15 => (value as i64).to_string(),
        None => value.to_string(),
    };
    if !group_thousands {
        return text;
    }

    let (integer, fraction) = text.split_once('.').unwrap_or((&text, ""));
    let digits = integer.trim_start_matches('-');
    let mut grouped = String::with_capacity(text.len() + digits.len() / 3);
    if integer.starts_with('-') { grouped.push('-'); }
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i) % 3 == 0 { grouped.push(','); }
        grouped.push(ch);
    }
    if !fraction.is_empty() {
        grouped.push('.');
        grouped.push_str(fraction);
    }
    grouped
}

/// 고정 소수 자릿수로 반올림하되, 정확한 중간값(.5)은 0에서 먼 쪽으로 올린다.
///
/// Rust의 `{:.N}` 형식은 정확한 중간값을 짝수 쪽으로 반올림하므로(2.5 → "2",
/// 0.125 → "0.12") 한컴/엑셀식 반올림(및 이전 대화상자의 toFixed/Math.round)과 다르다.
/// f64 값이 N자리에서 정확히 중간값이려면 `value * 2^(N+1)`이 홀수 정수여야 하므로
/// 그 경우만 정수 연산으로 직접 올리고, 나머지는 정확한 표준 형식을 그대로 쓴다.
fn format_fixed_half_away_from_zero(value: f64, digits: u8) -> String {
    let scaled = value * f64::from(1u32 << (u32::from(digits) + 1));
    if scaled.fract() != 0.0 || scaled.abs() >= 9_007_199_254_740_992.0 || scaled % 2.0 == 0.0 {
        return format!("{value:.digits$}", digits = usize::from(digits));
    }
    // value = m / 2^(N+1) (m 홀수) → value * 10^N = m * 5^N / 2, 분자는 홀수.
    let m = scaled as i128;
    let rounded = (m * 5i128.pow(u32::from(digits)) + m.signum()) / 2;
    let width = usize::from(digits) + 1;
    let magnitude = format!("{:0width$}", rounded.unsigned_abs(), width = width);
    let (integer, fraction) = magnitude.split_at(magnitude.len() - usize::from(digits));
    let sign = if rounded < 0 { "-" } else { "" };
    if fraction.is_empty() { format!("{sign}{integer}") } else { format!("{sign}{integer}.{fraction}") }
}

/// 셀 텍스트에서 숫자를 추출한다 (콤마 제거, 공백 무시).
fn parse_cell_number(text: &str) -> Option<f64> {
    let cleaned: String = text.chars()
        .filter(|c| !c.is_whitespace() && *c != ',')
        .collect();
    if cleaned.is_empty() {
        return None;
    }
    cleaned.parse::<f64>().ok()
}

fn json_escape(s: &str) -> String {
    let mut r = String::with_capacity(s.len() + 2);
    r.push('"');
    for c in s.chars() {
        match c {
            '"' => r.push_str("\\\""),
            '\\' => r.push_str("\\\\"),
            '\n' => r.push_str("\\n"),
            '\r' => r.push_str("\\r"),
            '\t' => r.push_str("\\t"),
            c if u32::from(c) < 0x20 => r.push_str(&format!("\\u{:04x}", u32::from(c))),
            _ => r.push(c),
        }
    }
    r.push('"');
    r
}
