import os

def count_files(directory=".", max_depth=5):
    total = 0

    for root, dirs, files in os.walk(directory):
        depth = os.path.relpath(root, directory).count(os.sep)

        if depth >= max_depth:
            dirs.clear()  # Don't descend any further

        total += len(files)

    return total

if __name__ == "__main__":
    directory = "."
    max_depth = 5

    print(f"Directory: {os.path.abspath(directory)}")
    print(f"Max depth: {max_depth}")
    print(f"Total files: {count_files(directory, max_depth)}")