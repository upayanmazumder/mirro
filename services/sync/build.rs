//! Generate the internal `BoardSync` server from the shared protobuf contract.
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut config = tonic_prost_build::Config::new();
    config.protoc_executable(protoc_bin_vendored::protoc_bin_path()?);
    tonic_prost_build::configure()
        .build_client(false)
        .compile_with_config(
            config,
            &["../../proto/mirro/sync/v1/sync.proto"],
            &["../../proto"],
        )?;
    println!("cargo:rerun-if-changed=../../proto/mirro/sync/v1/sync.proto");
    Ok(())
}
