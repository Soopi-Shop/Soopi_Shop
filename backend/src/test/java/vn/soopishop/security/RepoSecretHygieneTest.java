package vn.soopishop.security;

import org.junit.jupiter.api.Test;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * N1-48 Security Hygiene Check (QM-SEC-03):
 * Ensures production source, config, and workflow files do not contain hardcoded live API keys,
 * webhook secrets, or private keys, and that .gitignore protects .env files.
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

    private static final List<String> TEXT_EXTENSIONS = List.of(
            ".java", ".ts", ".tsx", ".js", ".mjs", ".cjs", ".json", ".yml", ".yaml",
            ".properties", ".sql", ".xml", ".html", ".css", ".md", ".sh", ".example"
    );

    @Test
    void productionSourcesAndConfigsContainNoHardcodedSecrets() throws IOException {
        Path repoRoot = resolveRepoRoot();
        List<Path> scanRoots = List.of(
                repoRoot.resolve("backend/src/main"),
                repoRoot.resolve("frontend/src"),
                repoRoot.resolve(".github/workflows"),
                repoRoot.resolve("docs"),
                repoRoot.resolve("backend/.env.example"),
                repoRoot.resolve("frontend/.env.example")
        );

        List<String> findings = new ArrayList<>();
        for (Path root : scanRoots) {
            if (!Files.exists(root)) continue;
            try (Stream<Path> walk = Files.walk(root)) {
                List<Path> files = walk
                        .filter(Files::isRegularFile)
                        .filter(RepoSecretHygieneTest::isTextSourceFile)
                        .toList();
                for (Path file : files) {
                    String content = Files.readString(file, StandardCharsets.UTF_8);
                    for (Pattern pattern : FORBIDDEN_SECRET_PATTERNS) {
                        if (pattern.matcher(content).find()) {
                            findings.add(repoRoot.relativize(file) + " matched " + pattern.pattern());
                        }
                    }
                }
            }
        }
        assertTrue(findings.isEmpty(), "Potential secrets found in repository: " + findings);
    }

    private static boolean isTextSourceFile(Path file) {
        String name = file.getFileName().toString().toLowerCase();
        return TEXT_EXTENSIONS.stream().anyMatch(name::endsWith);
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
