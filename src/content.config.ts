import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const blogCollection = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/blog" }),
  schema: z.object({
    title: z.string().optional(),
    description: z.string().optional(),
    pubDate: z.date().optional(),
    tags: z.array(z.string()).optional(),
    coverImage: z.string().optional(),
    coverCredit: z.string().optional(),
  }),
});

const projectsCollection = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/projects" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    launchDate: z.date(),
    techStack: z.array(z.string()),
    githubUrl: z.string().optional(),
    liveUrl: z.string().optional(),
    researchPaperUrl: z.string().optional(),
    coverImage: z.string().optional(),
  }),
});

const hackathonsCollection = defineCollection({
  loader: glob({ pattern: "**/*.{md,mdx}", base: "./src/content/hackathons" }),
  schema: z.object({
    title: z.string(),
    description: z.string(),
    date: z.date(),
    location: z.string(),
    event: z.string().optional(),
    duration: z.string().optional(),
    role: z.string().optional(),
    winStatus: z.string().optional(),
    techStack: z.array(z.string()),
    githubUrl: z.string().optional(),
    liveUrl: z.string().optional(),
    coverImage: z.string().optional(),
    hostLogos: z.array(z.object({
      src: z.string(),
      alt: z.string(),
      size: z.enum(['default', 'compact']).optional(),
    })).optional(),
  }),
});

export const collections = {
  blog: blogCollection,
  projects: projectsCollection,
  hackathons: hackathonsCollection,
};
