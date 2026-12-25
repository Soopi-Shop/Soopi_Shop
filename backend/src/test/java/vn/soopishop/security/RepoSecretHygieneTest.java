package vn.soopishop.security;

import org.junit.jupiter.api.Test;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * N1-48 Security Hygiene Check (QM-SEC-03):
 * Scans all git-tracked text files across the entire repository (source, tests, docs, READMEs,
 * docker-compose, workflows, env examples) to ensure no hardcoded live API keys, webhook secrets,
 * or private keys are committed, and verifies .gitignore protects .env files.
 */
class RepoSecretHygieneTest {

    private static final List<Pattern> FORBIDDEN_SECRET_PATTERNS = List.of(
            Pattern.compile("sk_live_[A-Za-z0-9]{12,}"),
            Pattern.compile("sk_test_[A-Za-z0-9]{12,}"),
            Pattern.compile("pk_live_[A-Za-z0-9]{12,}"),
            Pattern.compile("whsec_[A-Za-z0-9+/=]{16,}"),
            Pattern.compile("AIza[0-9A-Za-z_-]{35}"),
            Pattern.compile("AKIA[0-9A-Z]{16}"),
            Pattern.compile("ghp_[0-9A-Za-z]{36}"),
            Pattern.compile("-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----")
    );

    private static final Set<String> BINARY_EXTENSIONS = Set.of(
            ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico",
            ".woff", ".woff2", ".ttf", ".eot", ".otf",
            ".pdf", ".zip", ".jar", ".gz", ".tar", ".class"
    );

    private static final Set<String> FALLBACK_SKIP_DIRS = Set.of(
            ".git", "node_modules", "target", "dist", "build", ".idea", ".vscode", ".codex"
    );

    // Explicit allowlist of synthetic dummy values used in unit tests (never allowlist whole files).
    private static final Map<String, Set<String>> ALLOWED_TEST_FIXTURE_VALUES = Map.of(
            "backend/src/test/java/vn/soopishop/security/SecurityRbacTest.java",
            Set.of("whsec_" + "dGVzdC1zZWNyZXQtMDEyMzQ1Njc4OQ==")
    );

    @Test
    void repositoryTrackedFilesContainNoHardcodedSecrets() throws IOException {
        Path repoRoot = resolveRepoRoot();
        List<Path> files = listRepositoryFiles(repoRoot);
        assertFalse(files.isEmpty(), "Expected repository files to scan");

        List<String> findings = new ArrayList<>();
        for (Path file : files) {
            if (!Files.isRegularFile(file) || isBinaryFileName(file)) {
                continue;
            }
            byte[] bytes = Files.readAllBytes(file);
            if (containsNullByte(bytes)) {
                continue;
            }
            String relPath = repoRoot.relativize(file).toString().replace('\\', '/');
            Set<String> allowedValues = ALLOWED_TEST_FIXTURE_VALUES.getOrDefault(relPath, Set.of());
            String content = new String(bytes, StandardCharsets.UTF_8);

            for (Pattern pattern : FORBIDDEN_SECRET_PATTERNS) {
                Matcher matcher = pattern.matcher(content);
                while (matcher.find()) {
                    String matched = matcher.group();
                    if (!allowedValues.contains(matched)) {
                        findings.add(relPath + " matched " + pattern.pattern());
                    }
                }
            }
        }
        assertTrue(findings.isEmpty(), "Potential secrets found in repository: " + findings);
    }

    private static List<Path> listRepositoryFiles(Path repoRoot) throws IOException {
        try {
            Process process = new ProcessBuilder("git", "ls-files", "-z")
                    .directory(repoRoot.toFile())
                    .redirectErrorStream(true)
                    .start();
            String output;
            try (BufferedReader reader = new BufferedReader(
                    new InputStreamReader(process.getInputStream(), StandardCharsets.UTF_8))) {
                StringBuilder sb = new StringBuilder();
                char[] buf = new char[4096];
                int read;
                while ((read = reader.read(buf)) != -1) {
                    sb.append(buf, 0, read);
                }
                output = sb.toString();
            }
            int exitCode = process.waitFor();
            if (exitCode == 0 && !output.isEmpty()) {
                List<Path> tracked = new ArrayList<>();
                for (String entry : output.split("\0")) {
                    if (!entry.isEmpty()) {
                        tracked.add(repoRoot.resolve(entry));
                    }
                }
                return tracked;
            }
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
        } catch (IOException ignored) {
            // Fall back to filesystem walk when git binary is unavailable.
        }

        try (Stream<Path> walk = Files.walk(repoRoot)) {
            return walk
                    .filter(Files::isRegularFile)
                    .filter(path -> !isInSkippedDir(repoRoot.relativize(path)))
                    .toList();
        }
    }

    private static boolean isInSkippedDir(Path relativePath) {
        for (Path part : relativePath) {
            if (FALLBACK_SKIP_DIRS.contains(part.toString())) {
                return true;
            }
        }
        return false;
    }

    private static boolean isBinaryFileName(Path file) {
        String name = file.getFileName().toString().toLowerCase();
        int dot = name.lastIndexOf('.');
        return dot >= 0 && BINARY_EXTENSIONS.contains(name.substring(dot));
    }

    private static boolean containsNullByte(byte[] bytes) {
        int limit = Math.min(bytes.length, 8192);
        for (int i = 0; i < limit; i++) {
            if (bytes[i] == 0) {
                return true;
            }
        }
        return false;
    }

    @Test
    void gitignoreProtectsEnvFiles() throws IOException {
        Path repoRoot = resolveRepoRoot();
        String gitignore = Files.readString(repoRoot.resolve(".gitignore"), StandardCharsets.UTF_8);
        assertTrue(gitignore.contains(".env"), ".gitignore must exclude .env");
        assertTrue(gitignore.contains(".env.*"), ".gitignore must exclude .env.*");
    }

    private static Path resolveRepoRoot() {
        Path cwd = Path.of("").toAbsolutePath().normalize();
        if (Files.exists(cwd.resolve(".gitignore")) && Files.exists(cwd.resolve("backend"))) {
            return cwd;
        }
        Path parent = cwd.getParent();
        if (parent != null && Files.exists(parent.resolve(".gitignore"))) {
            return parent;
        }
        return cwd;
    }
}
