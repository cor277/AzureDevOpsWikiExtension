const path = require("path");
const CopyWebpackPlugin = require("copy-webpack-plugin");

module.exports = (env, argv) => ({
  target: "web",
  entry: { hub: "./src/hub/hub.tsx" },
  output: {
    filename: "[name]/[name].js",
    path: path.resolve(__dirname, "dist"),
    publicPath: "../"
  },
  devtool: argv.mode === "production" ? false : "inline-source-map",
  resolve: {
    extensions: [".ts", ".tsx", ".js"],
    alias: { "azure-devops-extension-sdk": path.resolve("node_modules/azure-devops-extension-sdk") }
  },
  module: {
    rules: [
      { test: /\.tsx?$/, loader: "ts-loader" },
      { test: /\.scss$/, use: ["style-loader", "css-loader", "sass-loader"] },
      { test: /\.css$/, use: ["style-loader", "css-loader"] },
      { test: /\.(woff2?|ttf|eot)$/, type: "asset/resource", generator: { filename: "fonts/[name][ext]" } },
      { test: /\.(png|svg)$/, type: "asset/inline" }
    ]
  },
  performance: { hints: false },
  plugins: [new CopyWebpackPlugin({ patterns: [{ from: "src/hub/hub.html", to: "hub/hub.html" }] })]
});
