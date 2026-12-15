// Run: groovy scripts/playwright-target.test.groovy
String source = new File('Jenkinsfile_CNP').text
String method = source.substring(source.indexOf('def configurePlaywrightEnvironment('), source.indexOf('def secrets = ['))
def check = { String target, boolean shared, Map supplied = [:] ->
    def env = [TEST_URL: 'https://preview.aat.platform.hmcts.net']
    def binding = new Binding([
        env: env, params: supplied, echo: { message -> },
        error: { message -> throw new IllegalArgumentException(message) }
    ])
    def script = new GroovyShell(binding).parse(method)
    def overrides = script.configurePlaywrightEnvironment(target, shared)
    assert env.TEST_URL == 'https://preview.aat.platform.hmcts.net'
    if (shared) {
        assert overrides.contains("TEST_URL=https://manage-case.${target}.platform.hmcts.net".toString())
        assert overrides.contains("EXUI_BASE_URL=https://manage-case.${target}.platform.hmcts.net".toString())
        assert overrides.contains("TEST_ENV=${target}".toString())
        assert overrides.every { !it.contains(target == 'demo' ? '.aat.' : '.demo.') }
    } else assert overrides == []
}
check('aat', false)
check('demo', true)
check('aat', true)
for (supplied in [[TEST_URL: 'https://manage-case.aat.platform.hmcts.net'], [S2S_URL: 'https://attacker.example/testing-support/lease']]) {
    boolean rejected = false
    try { check('demo', true, supplied) } catch (IllegalArgumentException expected) { rejected = true }
    assert rejected
}
println 'Target derivation, preview preservation and cross-environment rejection passed'
