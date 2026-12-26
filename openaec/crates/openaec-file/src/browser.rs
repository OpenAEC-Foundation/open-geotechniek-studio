//! [`merged`] as WebAssembly for the browser version of a tool. `file.ts` is the other side.
//!
//! After a change in this crate, build `kit/shared/openaec-kit/openaec-file.wasm` again and copy it there:
//!
//! ```sh
//! CARGO_PROFILE_RELEASE_OPT_LEVEL=z CARGO_PROFILE_RELEASE_LTO=true CARGO_PROFILE_RELEASE_STRIP=true \
//! CARGO_PROFILE_RELEASE_CODEGEN_UNITS=1 CARGO_PROFILE_RELEASE_PANIC=abort \
//! cargo rustc -p openaec-file --lib --release --target wasm32-unknown-unknown --crate-type cdylib
//! ```
use serde::Deserialize;

#[derive(Deserialize)]
struct Asked {
    text: String,
    base: String,
    ours: String,
    separate: Vec<String>,
}

/// Memory for `len` bytes; [`openaec_file_merged`] takes it back.
#[no_mangle]
pub extern "C" fn openaec_file_alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// Takes a block with [`Asked`] in JSON and gives a new one: four bytes with the length of the rest (little endian), one
/// byte that is 1 for an error, and the text. That block stays until the page closes: a person saves a few times.
///
/// # Safety
/// `pointer` and `len` are those of a block from [`openaec_file_alloc`], filled by the caller.
#[no_mangle]
pub unsafe extern "C" fn openaec_file_merged(pointer: *mut u8, len: usize) -> *const u8 {
    let asked = Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, len));
    let answer = serde_json::from_slice(&asked).map_err(|e| e.to_string()).and_then(|Asked { text, base, ours, separate }| {
        let separate: Vec<&str> = separate.iter().map(String::as_str).collect();
        crate::merged(&text, &base, &ours, None, &separate).map(|(file, _)| file).map_err(|e| e.why)
    });
    let (error, text) = match &answer {
        Ok(text) => (0, text),
        Err(text) => (1, text),
    };
    let mut block = Vec::with_capacity(5 + text.len());
    block.extend((text.len() as u32 + 1).to_le_bytes());
    block.push(error);
    block.extend(text.as_bytes());
    Box::leak(block.into_boxed_slice()).as_ptr()
}
