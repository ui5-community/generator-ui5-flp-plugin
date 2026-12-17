import url from "url";

// all below required dependencies need to be listed
// as dependencies in the package.json (not devDeps!)
import Generator from "yeoman-generator";
import yosay from "yosay";
import chalk from "chalk";
import { glob } from "glob";
import packageJson from "package-json";
import semver from "semver";
import upath from "upath";

// used when no author is given and none can be derived from the git configuration
const defaultAuthor = "UI5 Developer";

const __dirname = url.fileURLToPath(new URL(".", import.meta.url));

export default class extends Generator {
    static displayName = "Create a new Fiori Launchpad Plugin";
    static nestedGenerators = ["wdi5"]; // add wdi5 support

    constructor(args, opts) {
        super(args, opts, {
            // disable the Yeoman 5 package-manager logic (auto install)!
            customInstallTask: "disabled"
        });
    }

    prompting() {
        // Have Yeoman greet the user.
        if (!this.options.embedded) {
            this.log(yosay(`Welcome to the ${chalk.red("generator-flp-plugin")} generator!`));
        }

        const fwkInfo = {
            SAPUI5: {
                minVersion: "1.77.0",
                cdnDomain: "ui5.sap.com",
                npmPackage: "@sapui5/distribution-metadata"
            }
        };

        const prompts = [
            {
                type: "input",
                name: "projectname",
                message: "How do you want to name this project?",
                validate: (s) => {
                    if (/^\d*[a-zA-Z][a-zA-Z0-9]*$/g.test(s)) {
                        return true;
                    }
                    return "Please use alpha numeric characters only for the project name.";
                },
                default: "myFlpPlugin"
            },
            {
                type: "input",
                name: "namespace",
                message: "Enter your application id (namespace)?",
                validate: (s) => {
                    if (/^[a-zA-Z0-9][a-zA-Z0-9_.]*$/g.test(s)) {
                        return true;
                    }

                    return "Please use alpha numeric characters and dots only for the namespace.";
                },
                default: "com.myorg.myflpplugin"
            },
            {
                type: "list",
                name: "framework",
                message: "Which framework do you want to use?",
                choices: Object.keys(fwkInfo),
                default: Object.keys(fwkInfo)[0]
            },
            {
                when: (response) => {
                    this._minFwkVersion = fwkInfo[response.framework].minVersion;
                    return true;
                },
                type: "input", // HINT: we could also use the version info from OpenUI5/SAPUI5 to provide a selection!
                name: "frameworkVersion",
                message: "Which framework version do you want to use?",
                default: async (answers) => {
                    const minVersion = fwkInfo[answers.framework].minVersion;
                    const npmPackage = fwkInfo[answers.framework].npmPackage;
                    try {
                        return (
                            await packageJson(npmPackage, {
                                version: "*" // use highest version, not latest!
                            })
                        ).version;
                    } catch (ex) {
                        chalk.red("Failed to lookup latest version for ${npmPackage}! Fallback to min version...");
                        return minVersion[answers.framework];
                    }
                },
                validate: (v) => {
                    return (
                        (v && semver.valid(v) && semver.gte(v, this._minFwkVersion)) ||
                        chalk.red(
                            `Framework requires the min version ${this._minFwkVersion} due to the availability of the NPM packages!`
                        )
                    );
                }
            },
            {
                type: "checkbox",
                name: "features",
                message: "Do you want to add sample code?",
                choices: () => {
                    return [
                        "Add button to launchpad header",
                        "Add a launchpad footer with button",
                        "Add buttons to Me Area"
                    ];
                },
                default: []
            },
            {
                type: "input",
                name: "author",
                message: "Who is the author of the FLP Plugin?",
                default: this.user.git.name() || defaultAuthor
            },
            {
                type: "confirm",
                name: "newdir",
                message: "Would you like to create a new directory for the application?",
                default: true
            },
            {
                type: "confirm",
                name: "initrepo",
                message: "Would you like to initialize a local git repository for the application?",
                default: true
            }
        ];

        return this.prompt(prompts).then((props) => {
            props.author = props.author || defaultAuthor; // e.g. no git user name configured and the prompt was confirmed empty
            // use the namespace and the application name as new subdirectory
            if (props.newdir) {
                this.destinationRoot(this.destinationPath(`${props.namespace}`));
            }
            delete props.newdir;

            // apply the properties
            this.config.set(props);

            // appId + appURI
            this.config.set("appId", `${props.namespace}`);
            this.config.set("appURI", `${props.namespace.split(".").join("/")}`);

            // CDN domain
            this.config.set("cdnDomain", fwkInfo[props.framework].cdnDomain);

            // default theme
            if (semver.gte(props.frameworkVersion, "1.108.0")) {
                this.config.set("defaultTheme", "sap_horizon");
            } else {
                this.config.set("defaultTheme", "sap_fiori_3");
            }

            // set qunit coverage file
            if (semver.gte(props.frameworkVersion, "1.113.0")) {
                this.config.set("qunitCoverageFile", `qunit-coverage-istanbul.js`);
            } else {
                this.config.set("qunitCoverageFile", `qunit-coverage.js`);
            }

            // version parameters
            this.config.set("gte1_98_0", semver.gte(props.frameworkVersion, "1.98.0"));
            this.config.set("gte1_104_0", semver.gte(props.frameworkVersion, "1.104.0"));
        });
    }

    writing() {
        const oConfig = this.config.getAll();

        this.sourceRoot(upath.join(__dirname, "templates"));
        glob.sync("**", {
            cwd: this.sourceRoot(),
            nodir: true
        }).forEach((file) => {
            const sOrigin = this.templatePath(file);
            let sTarget = this.destinationPath(file.replace(/^_/, "").replace(/\/_/, "/"));

            this.fs.copyTpl(sOrigin, sTarget, oConfig);
        });
    }

    install() {
        this.config.set("setupCompleted", true);
        this.spawnCommandSync("npm", ["install"], {
            cwd: this.destinationPath()
        });
    }

    end() {
        if (this.config.get("initrepo")) {
            // a failing git command (e.g. git not installed or no git user identity configured)
            // must not fail the generator: the project itself has already been created successfully
            try {
                this.spawnCommandSync("git", ["init", "--quiet"], {
                    cwd: this.destinationPath()
                });
                this.spawnCommandSync("git", ["add", "."], {
                    cwd: this.destinationPath()
                });
            } catch (e) {
                this.log(
                    chalk.yellow(
                        `⚠  The git repository could not be initialized (${e.shortMessage || e.message}). The project has been created nevertheless.`
                    )
                );
                return;
            }
            try {
                this.spawnCommandSync("git", ["commit", "--quiet", "--allow-empty", "-m", "Initial commit"], {
                    cwd: this.destinationPath()
                });
            } catch (e) {
                this.log(
                    chalk.yellow(
                        `⚠  The git repository has been initialized, but the initial commit could not be created (${e.shortMessage || e.message}).\n` +
                            "   This usually means that no git user identity is configured. The project has been created nevertheless.\n" +
                            '   To create the commit, run: git config --global user.name "Your Name" && git config --global user.email "you@example.com" && git commit -m "Initial commit"'
                    )
                );
            }
        }
    }
}
