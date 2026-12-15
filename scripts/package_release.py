from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZIP_DEFLATED, ZipFile


def make_zip(dist: Path, readme: Path, output: Path) -> Path:
    index = dist / "index.html"
    if not index.is_file():
        raise FileNotFoundError(f"Arquivo inicial ausente: {index}")

    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as temporary:
        archive_path = Path(temporary) / output.name
        with ZipFile(archive_path, "w", compression=ZIP_DEFLATED) as archive:
            for source in sorted(dist.rglob("*")):
                if source.is_file():
                    archive.write(source, (Path("dist") / source.relative_to(dist)).as_posix())
            archive.write(readme, "README.md")
        archive_path.replace(output)
    return output


if __name__ == "__main__":
    root = Path(__file__).resolve().parents[1]
    output = root / "release" / "music-map-studio-v1.1.0.zip"
    print(make_zip(root / "dist", root / "README.md", output))
